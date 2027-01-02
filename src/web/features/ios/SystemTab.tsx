import { Alert, AlertDescription } from "@freewind-ui/primitives/alert"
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
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import { Input } from "@freewind-ui/primitives/input"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@freewind-ui/primitives/table"
import type { IosDevice, IosProcess } from "@shared/api-contract"
import { describeError, formatBytes } from "@shared/format"
import {
  Bug,
  FileText,
  Play,
  RefreshCw,
  Search,
  Square,
  Trash2,
  TriangleAlert,
} from "lucide-react"
import { useMemo, useState } from "react"
import {
  useActOnIosFile,
  useActOnIosService,
  useIosControlAction,
  useIosCrashLogs,
  useIosFileContent,
  useIosProcesses,
  useIosServices,
  useKillIosProcess,
} from "./queries"

type SystemTabProps = {
  device: IosDevice
}

type SystemSubView = "processes" | "services" | "crashes"

export const SystemTab = ({ device }: SystemTabProps) => {
  const [subView, setSubView] = useState<SystemSubView>("processes")
  const [procFilter, setProcFilter] = useState("")
  const [svcFilter, setSvcFilter] = useState("")
  const [onlyRunningSvc, setOnlyRunningSvc] = useState(false)
  const [killTarget, setKillTarget] = useState<{
    proc: IosProcess
    signal: "TERM" | "KILL"
  } | null>(null)
  const [activeLogPath, setActiveLogPath] = useState<string | null>(null)
  const [deleteLogPath, setDeleteLogPath] = useState<string | null>(null)

  const procsQuery = useIosProcesses(device.id, subView === "processes")
  const servicesQuery = useIosServices(device.id, subView === "services")
  const crashLogsQuery = useIosCrashLogs(device.id, subView === "crashes")
  const logContentQuery = useIosFileContent(device.id, activeLogPath)

  const killMutation = useKillIosProcess(device.id)
  const svcMutation = useActOnIosService(device.id)
  const controlMutation = useIosControlAction(device.id)
  const fileActionMutation = useActOnIosFile(device.id)

  const filteredProcs = useMemo(() => {
    const q = procFilter.trim().toLowerCase()
    return (procsQuery.data?.processes ?? []).filter((proc) => {
      if (!q) return true
      return (
        proc.command.toLowerCase().includes(q) || String(proc.pid).includes(q)
      )
    })
  }, [procsQuery.data?.processes, procFilter])

  const filteredSvcs = useMemo(() => {
    const q = svcFilter.trim().toLowerCase()
    return (servicesQuery.data?.services ?? []).filter((svc) => {
      if (onlyRunningSvc && svc.pid === null) return false
      if (!q) return true
      return svc.label.toLowerCase().includes(q)
    })
  }, [servicesQuery.data?.services, svcFilter, onlyRunningSvc])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant={subView === "processes" ? "default" : "outline"}
          onClick={() => setSubView("processes")}
        >
          进程管理
          {procsQuery.data ? `（${procsQuery.data.processes.length}）` : ""}
        </Button>
        <Button
          size="sm"
          variant={subView === "services" ? "default" : "outline"}
          onClick={() => setSubView("services")}
        >
          launchctl 服务
          {servicesQuery.data
            ? `（${servicesQuery.data.services.length}）`
            : ""}
        </Button>
        <Button
          size="sm"
          variant={subView === "crashes" ? "default" : "outline"}
          onClick={() => setSubView("crashes")}
        >
          崩溃日志
          {crashLogsQuery.data ? `（${crashLogsQuery.data.logs.length}）` : ""}
        </Button>
      </div>

      {/* 进程列表 */}
      {subView === "processes" ? (
        <Card size="sm">
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-sm">运行中进程</CardTitle>
                <CardDescription>
                  支持终止进程，以及 Dopamine 下的 `jbctl proc_set_debugged`
                  调试标记。
                </CardDescription>
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={procsQuery.isFetching}
                onClick={() => void procsQuery.refetch()}
              >
                <RefreshCw
                  className={procsQuery.isFetching ? "animate-spin" : ""}
                  aria-hidden="true"
                />
                刷新
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <Input
              size="sm"
              value={procFilter}
              onChange={(e) => setProcFilter(e.target.value)}
              placeholder="按进程路径或 PID 搜索…"
              startAddon={<Search aria-hidden="true" />}
              clearable
              onClear={() => setProcFilter("")}
            />
            {procsQuery.isError ? (
              <Alert variant="destructive">
                <TriangleAlert aria-hidden="true" />
                <AlertDescription>
                  {describeError(procsQuery.error)}
                </AlertDescription>
              </Alert>
            ) : procsQuery.isLoading ? (
              <Skeleton className="h-48 w-full" />
            ) : (
              <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>PID</TableHead>
                      <TableHead>CPU%</TableHead>
                      <TableHead>MEM%</TableHead>
                      <TableHead>时长</TableHead>
                      <TableHead>命令</TableHead>
                      <TableHead className="whitespace-nowrap">操作</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredProcs.slice(0, 200).map((proc) => (
                      <TableRow key={proc.pid}>
                        <TableCell className="font-mono text-xs tabular-nums">
                          {proc.pid}
                        </TableCell>
                        <TableCell className="font-mono text-xs tabular-nums">
                          {proc.cpuPercent ?? "—"}
                        </TableCell>
                        <TableCell className="font-mono text-xs tabular-nums">
                          {proc.memPercent ?? "—"}
                        </TableCell>
                        <TableCell className="font-mono text-xs whitespace-nowrap">
                          {proc.elapsed ?? "—"}
                        </TableCell>
                        <TableCell className="max-w-[340px] truncate font-mono text-xs">
                          {proc.command}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <div className="flex items-center gap-1">
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              title="标记调试态（jbctl proc_set_debugged）"
                              aria-label={`标记 PID ${proc.pid} 可调试`}
                              disabled={
                                proc.pid === 1 || controlMutation.isPending
                              }
                              onClick={() =>
                                void controlMutation.mutateAsync({
                                  action: "debug-pid",
                                  pid: proc.pid,
                                })
                              }
                            >
                              <Bug aria-hidden="true" />
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={
                                proc.pid === 1 || killMutation.isPending
                              }
                              onClick={() =>
                                setKillTarget({ proc, signal: "TERM" })
                              }
                            >
                              结束
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      {/* launchctl 服务 */}
      {subView === "services" ? (
        <Card size="sm">
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-sm">launchctl 守护进程</CardTitle>
              <Button
                size="sm"
                variant="outline"
                disabled={servicesQuery.isFetching}
                onClick={() => void servicesQuery.refetch()}
              >
                <RefreshCw
                  className={servicesQuery.isFetching ? "animate-spin" : ""}
                  aria-hidden="true"
                />
                刷新
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-[200px] flex-1">
                <Input
                  size="sm"
                  value={svcFilter}
                  onChange={(e) => setSvcFilter(e.target.value)}
                  placeholder="搜索服务 Label…"
                  startAddon={<Search aria-hidden="true" />}
                  clearable
                  onClear={() => setSvcFilter("")}
                />
              </div>
              <Button
                size="sm"
                variant={onlyRunningSvc ? "secondary" : "outline"}
                onClick={() => setOnlyRunningSvc((v) => !v)}
              >
                仅运行中
              </Button>
            </div>

            {servicesQuery.isError ? (
              <Alert variant="destructive">
                <TriangleAlert aria-hidden="true" />
                <AlertDescription>
                  {describeError(servicesQuery.error)}
                </AlertDescription>
              </Alert>
            ) : servicesQuery.isLoading ? (
              <Skeleton className="h-48 w-full" />
            ) : (
              <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>状态</TableHead>
                      <TableHead>PID</TableHead>
                      <TableHead>Exit</TableHead>
                      <TableHead>Label</TableHead>
                      <TableHead className="whitespace-nowrap">操作</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredSvcs.slice(0, 200).map((svc) => (
                      <TableRow key={svc.label}>
                        <TableCell className="whitespace-nowrap">
                          <Badge
                            variant={svc.pid !== null ? "default" : "outline"}
                            className="text-[11px]"
                          >
                            {svc.pid !== null ? "运行中" : "空闲"}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-mono text-xs tabular-nums">
                          {svc.pid ?? "—"}
                        </TableCell>
                        <TableCell className="font-mono text-xs tabular-nums">
                          {svc.status ?? "—"}
                        </TableCell>
                        <TableCell className="font-mono text-xs break-all">
                          {svc.label}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <div className="flex gap-1">
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              aria-label={`启动 ${svc.label}`}
                              disabled={svcMutation.isPending}
                              onClick={() =>
                                void svcMutation.mutateAsync({
                                  label: svc.label,
                                  action: "start",
                                })
                              }
                            >
                              <Play aria-hidden="true" />
                            </Button>
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              aria-label={`停止 ${svc.label}`}
                              disabled={svcMutation.isPending}
                              onClick={() =>
                                void svcMutation.mutateAsync({
                                  label: svc.label,
                                  action: "stop",
                                })
                              }
                            >
                              <Square aria-hidden="true" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      {/* 崩溃日志 */}
      {subView === "crashes" ? (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
          <Card size="sm">
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-sm">CrashReporter 日志</CardTitle>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={crashLogsQuery.isFetching}
                  onClick={() => void crashLogsQuery.refetch()}
                >
                  <RefreshCw
                    className={crashLogsQuery.isFetching ? "animate-spin" : ""}
                    aria-hidden="true"
                  />
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-1">
              {crashLogsQuery.isLoading ? (
                <Skeleton className="h-44 w-full" />
              ) : crashLogsQuery.isError ? (
                <Alert variant="destructive">
                  <AlertDescription>
                    {describeError(crashLogsQuery.error)}
                  </AlertDescription>
                </Alert>
              ) : (crashLogsQuery.data?.logs ?? []).length === 0 ? (
                <p className="py-4 text-center text-xs text-muted-foreground">
                  暂无崩溃日志。
                </p>
              ) : (
                <div className="max-h-[460px] space-y-1 overflow-y-auto">
                  {(crashLogsQuery.data?.logs ?? []).map((log) => (
                    <div
                      key={log.path}
                      className={`flex items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-xs ${
                        activeLogPath === log.path
                          ? "border-primary bg-subtle/60"
                          : "hover:bg-subtle/40"
                      }`}
                    >
                      <button
                        type="button"
                        className="min-w-0 flex-1 text-left"
                        onClick={() => setActiveLogPath(log.path)}
                      >
                        <div className="flex items-center gap-1.5 font-mono font-medium">
                          <FileText className="size-3.5 shrink-0" />
                          <span className="truncate">{log.name}</span>
                        </div>
                        <div className="text-muted-foreground">
                          {[
                            log.sizeBytes !== null
                              ? formatBytes(log.sizeBytes)
                              : null,
                            log.modifiedAt,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </div>
                      </button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`删除 ${log.name}`}
                        onClick={() => setDeleteLogPath(log.path)}
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card size="sm">
            <CardHeader className="pb-2">
              <CardTitle className="truncate font-mono text-xs">
                {activeLogPath ?? "选择左侧日志查看内容"}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {logContentQuery.isLoading ? (
                <Skeleton className="h-64 w-full" />
              ) : logContentQuery.isError ? (
                <Alert variant="destructive">
                  <AlertDescription>
                    {describeError(logContentQuery.error)}
                  </AlertDescription>
                </Alert>
              ) : logContentQuery.data ? (
                <pre className="max-h-[460px] overflow-auto rounded-md bg-subtle p-3 font-mono text-xs whitespace-pre-wrap break-all">
                  {logContentQuery.data.content || "（空文件或二进制内容）"}
                </pre>
              ) : (
                <p className="py-12 text-center text-xs text-muted-foreground">
                  点击左侧任意 `.ips` / `.session` 日志查看详情。
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* 终止进程确认 */}
      <AlertDialog
        open={killTarget !== null}
        onOpenChange={(open) => {
          if (!open) setKillTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              终止进程 PID {killTarget?.proc.pid}？
            </AlertDialogTitle>
            <AlertDialogDescription className="font-mono text-xs break-all">
              {killTarget?.proc.command}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (killTarget) {
                  void killMutation.mutateAsync({
                    pid: killTarget.proc.pid,
                    signal: "TERM",
                  })
                }
                setKillTarget(null)
              }}
            >
              发送 SIGTERM
            </AlertDialogAction>
            <AlertDialogAction
              onClick={() => {
                if (killTarget) {
                  void killMutation.mutateAsync({
                    pid: killTarget.proc.pid,
                    signal: "KILL",
                  })
                }
                setKillTarget(null)
              }}
            >
              强制 SIGKILL
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 删除崩溃日志确认 */}
      <AlertDialog
        open={deleteLogPath !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteLogPath(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除该崩溃日志？</AlertDialogTitle>
            <AlertDialogDescription className="font-mono text-xs break-all">
              {deleteLogPath}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleteLogPath) {
                  void fileActionMutation.mutateAsync({
                    action: "delete",
                    path: deleteLogPath,
                  })
                  if (activeLogPath === deleteLogPath) setActiveLogPath(null)
                }
                setDeleteLogPath(null)
              }}
            >
              确认删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
