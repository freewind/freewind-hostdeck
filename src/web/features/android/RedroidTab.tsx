import { SplitButton } from "@freewind-ui/components/split-button"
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
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import { DropdownMenuItem } from "@freewind-ui/primitives/dropdown-menu"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Input } from "@freewind-ui/primitives/input"
import { Label } from "@freewind-ui/primitives/label"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { Switch } from "@freewind-ui/primitives/switch"
import {
  DOCKER_RESTART_POLICIES,
  type DockerRestartPolicy,
} from "@shared/api-contract"
import { formatBytes } from "@shared/format"
import {
  Check,
  Copy,
  FileText,
  MonitorSmartphone,
  Play,
  Plus,
  Power,
  Square,
  Terminal,
  Trash2,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import {
  useAndroidRedroid,
  useAndroidRedroidAction,
  useAndroidRedroidLogs,
  useAndroidRedroidVmAction,
  useStartRedroidContainer,
  useUpdateRedroidRestartPolicy,
  useUpdateRedroidVmAutoStart,
  useViewRedroidContainer,
} from "./queries"

const RESTART_POLICY_LABELS: Record<DockerRestartPolicy, string> = {
  no: "不自启",
  always: "总是自启",
  "unless-stopped": "开机自启",
  "on-failure": "仅崩溃重启",
}

const RESTART_POLICY_DESCRIPTIONS: Record<DockerRestartPolicy, string> = {
  no: "不会自动启动，需要手动点「启动」。",
  "unless-stopped":
    "推荐：重启电脑或崩溃后自动启动；你手动点「停止」后就保持停止。",
  always: "重启电脑或容器退出后都会自动启动，即使之前手动停止过。",
  "on-failure": "只有报错退出时才重启，开机不会自动启动。",
}

const isAutoStartPolicy = (policy: DockerRestartPolicy): boolean =>
  policy === "always" || policy === "unless-stopped"

const copyText = async (text: string, label: string) => {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(`已复制${label}`)
  } catch {
    toast.error("复制失败，请检查剪贴板权限")
  }
}

type RedroidTabProps = {
  onOpenAdb: (serial: string) => void
  onOpenScrcpy: (serial: string) => void
}

export const RedroidTab = ({ onOpenAdb, onOpenScrcpy }: RedroidTabProps) => {
  const query = useAndroidRedroid()
  const vmMutation = useAndroidRedroidVmAction()
  const vmAutoStartMutation = useUpdateRedroidVmAutoStart()
  const startMutation = useStartRedroidContainer()
  const actionMutation = useAndroidRedroidAction()
  const policyMutation = useUpdateRedroidRestartPolicy()
  const viewMutation = useViewRedroidContainer()

  const [createOpen, setCreateOpen] = useState(false)
  const [removeId, setRemoveId] = useState<number | null>(null)
  const [logId, setLogId] = useState<number | null>(null)
  const logsQuery = useAndroidRedroidLogs(logId)

  const [newId, setNewId] = useState("1")
  const [width, setWidth] = useState("720")
  const [height, setHeight] = useState("1280")
  const [dpi, setDpi] = useState("320")
  const [createAutoStart, setCreateAutoStart] = useState(true)

  const busy =
    vmMutation.isPending ||
    vmAutoStartMutation.isPending ||
    startMutation.isPending ||
    actionMutation.isPending ||
    policyMutation.isPending

  const handleStartCustom = async () => {
    await startMutation.mutateAsync({
      id: Number.parseInt(newId, 10) || 1,
      width: Number.parseInt(width, 10) || 720,
      height: Number.parseInt(height, 10) || 1280,
      dpi: Number.parseInt(dpi, 10) || 320,
      autoStart: createAutoStart,
    })
    setCreateOpen(false)
  }

  if (query.error) {
    return (
      <Alert variant="destructive">
        <AlertTitle>读取 Redroid 状态失败</AlertTitle>
        <AlertDescription>{query.error.message}</AlertDescription>
      </Alert>
    )
  }

  if (query.isPending) {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-28" />
        <Skeleton className="h-36" />
      </div>
    )
  }

  const data = query.data
  if (!data) return null
  const { vm } = data
  const memPct =
    vm.memoryUsedBytes !== null && vm.memoryTotalBytes
      ? Math.min(
          100,
          Math.round((vm.memoryUsedBytes / vm.memoryTotalBytes) * 100)
        )
      : null

  return (
    <div className="flex flex-col gap-3">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="text-base">Lima VM：{vm.vmName}</CardTitle>
            {vm.exists ? (
              <SplitButton
                size="sm"
                variant={vm.running ? "default" : "secondary"}
                disabled={busy}
                menuClassName="w-max min-w-36"
                menuAriaLabel={`切换 Lima VM ${vm.vmName} 状态`}
                menu={
                  vm.running ? (
                    <DropdownMenuItem
                      variant="destructive"
                      onClick={() => vmMutation.mutate("stop")}
                    >
                      <Power />
                      停止 VM（归还内存）
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem
                      onClick={() => vmMutation.mutate("start")}
                    >
                      <Play />
                      启动 VM
                    </DropdownMenuItem>
                  )
                }
              >
                {vm.status}
              </SplitButton>
            ) : (
              <Badge variant="secondary">{vm.status}</Badge>
            )}
            {vm.vmType ? <Badge variant="outline">{vm.vmType}</Badge> : null}
            <Badge variant={vm.dockerReady ? "default" : "outline"}>
              Docker {vm.dockerReady ? "就绪" : "未就绪"}
            </Badge>
            <Badge variant={vm.binderReady ? "default" : "outline"}>
              binderfs {vm.binderReady ? "就绪" : "未就绪"}
            </Badge>
          </div>
          {vm.running ? (
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={busy}
                onClick={() => {
                  const nextId =
                    Math.max(0, ...data.containers.map((c) => c.id)) + 1
                  setNewId(String(Math.min(10, nextId)))
                  setCreateOpen(true)
                }}
              >
                <Plus />
                新建 / 启动容器
              </Button>
            </div>
          ) : null}
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-xs">
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-muted-foreground">
            <span>CPU：{vm.cpus ?? "—"} 核</span>
            <span>
              内存：
              {vm.memoryUsedBytes !== null && vm.memoryTotalBytes
                ? `${formatBytes(vm.memoryUsedBytes)} / ${formatBytes(vm.memoryTotalBytes)} (${memPct}%)`
                : vm.memoryTotalBytes
                  ? formatBytes(vm.memoryTotalBytes)
                  : "—"}
            </span>
            <span>镜像：{vm.imageInstalled ? vm.imageName : "尚未拉取"}</span>
            <span>
              本机 scrcpy：{data.scrcpyInstalled ? "已安装" : "未安装"}
            </span>
          </div>
          {memPct !== null ? (
            <div className="h-2 w-full overflow-hidden rounded-full bg-subtle">
              <div
                className="h-full bg-primary transition-all"
                style={{ width: `${memPct}%` }}
              />
            </div>
          ) : null}
          {vm.exists && vm.autoStart !== null ? (
            <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2">
              <div className="min-w-0">
                <Label
                  htmlFor="redroid-vm-autostart"
                  className="text-xs font-medium"
                >
                  Lima VM 开机自启（com.freewind.lima.redroid）
                </Label>
                <p className="text-[11px] text-muted-foreground">
                  登录后自动拉起虚拟机；搭配容器「开机自启」即可像真手机一样常驻挂机。
                </p>
              </div>
              <Switch
                id="redroid-vm-autostart"
                checked={vm.autoStart}
                disabled={busy}
                onCheckedChange={(enabled) =>
                  vmAutoStartMutation.mutate({ enabled })
                }
              />
            </div>
          ) : null}
          <p className="text-muted-foreground">
            不用时点击「停止 VM（归还内存）」可将 VM 占用的内存释放回 macOS。
          </p>
          <p className="text-muted-foreground">
            兼容提示：常规 EGL/GLES 应用正常渲染；CPUI（
            <code className="font-mono">cpui-render</code>）应用因 Redroid 12 的{" "}
            <code className="font-mono">gralloc.redroid.so</code> 与{" "}
            <code className="font-mono">ANativeWindow::lock</code>{" "}
            不兼容会黑屏，请改用 AVD 或真机测试。
          </p>
        </CardContent>
      </Card>

      {!vm.running ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>
              {vm.exists ? "Lima redroid VM 当前已停止" : "尚未创建 redroid VM"}
            </EmptyTitle>
            <EmptyDescription>
              {vm.exists
                ? "点击上方「启动 VM」后即可管理 Redroid 容器（启动约 10 秒）。"
                : "请先在终端按方案创建 Lima redroid 虚拟机。"}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : data.containers.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>暂无 Redroid 容器</EmptyTitle>
            <EmptyDescription>
              点击上方「新建 / 启动容器」创建第 1 台安卓容器（约 4 秒就绪）。
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {data.containers.map((item) => (
            <Card key={item.name} className="min-w-0">
              <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <CardTitle className="truncate text-base">
                    {item.name}
                  </CardTitle>
                  <SplitButton
                    size="sm"
                    variant={item.running ? "default" : "secondary"}
                    disabled={busy}
                    menuClassName="w-max min-w-24"
                    menuAriaLabel={`切换容器 ${item.name} 状态`}
                    menu={
                      item.running ? (
                        <DropdownMenuItem
                          variant="destructive"
                          onClick={() =>
                            actionMutation.mutate({
                              action: "stop",
                              id: item.id,
                            })
                          }
                        >
                          <Square />
                          停止
                        </DropdownMenuItem>
                      ) : (
                        <DropdownMenuItem
                          onClick={() =>
                            startMutation.mutate({
                              id: item.id,
                              width: 720,
                              height: 1280,
                              dpi: 320,
                            })
                          }
                        >
                          <Play />
                          启动
                        </DropdownMenuItem>
                      )
                    }
                  >
                    {item.running
                      ? item.bootCompleted
                        ? "已就绪"
                        : "启动中"
                      : "已停止"}
                  </SplitButton>
                  {item.running ? (
                    <Badge
                      variant={item.adbConnected ? "outline" : "destructive"}
                    >
                      ADB {item.adbConnected ? "已连接" : "未连"}
                    </Badge>
                  ) : null}
                  <SplitButton
                    size="sm"
                    variant={
                      isAutoStartPolicy(item.restartPolicy)
                        ? "secondary"
                        : "outline"
                    }
                    disabled={busy}
                    menuAlign="start"
                    menuClassName="w-64"
                    menuAriaLabel={`修改容器 ${item.name} 自启策略`}
                    menu={DOCKER_RESTART_POLICIES.map((policy) => {
                      const active = item.restartPolicy === policy
                      return (
                        <DropdownMenuItem
                          key={policy}
                          className="flex flex-col items-start gap-0.5 py-1.5"
                          onClick={() => {
                            if (active) return
                            policyMutation.mutate({
                              id: item.id,
                              restartPolicy: policy,
                            })
                          }}
                        >
                          <div className="flex w-full items-center gap-1.5">
                            <span className="text-xs font-medium">
                              {RESTART_POLICY_LABELS[policy]}
                            </span>
                            {active ? (
                              <Check className="ml-auto size-3.5" />
                            ) : null}
                          </div>
                          <span className="whitespace-normal text-[11px] font-normal text-muted-foreground">
                            {RESTART_POLICY_DESCRIPTIONS[policy]}
                          </span>
                        </DropdownMenuItem>
                      )
                    })}
                  >
                    {RESTART_POLICY_LABELS[item.restartPolicy]}
                  </SplitButton>
                </div>
                <Badge variant="outline">:{item.port}</Badge>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <div className="grid grid-cols-1 gap-y-1 text-xs sm:grid-cols-2">
                  <div>
                    <span className="text-muted-foreground">状态：</span>
                    <span className="font-medium">{item.status}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">地址：</span>
                    <span className="font-mono">{item.adbAddress}</span>
                  </div>
                  {item.memoryUsageText ? (
                    <div>
                      <span className="text-muted-foreground">内存：</span>
                      <span className="font-medium">
                        {item.memoryUsageText}
                      </span>
                    </div>
                  ) : null}
                  {item.cpuPercent ? (
                    <div>
                      <span className="text-muted-foreground">CPU：</span>
                      <span className="font-medium">{item.cpuPercent}</span>
                    </div>
                  ) : null}
                </div>

                <div className="flex flex-wrap gap-2">
                  {item.running ? (
                    <SplitButton
                      variant="outline"
                      size="sm"
                      disabled={!data.scrcpyInstalled || viewMutation.isPending}
                      menuDisabled={false}
                      menuAriaLabel={`更多 ${item.name} 投屏与连接操作`}
                      onClick={() => viewMutation.mutate(item.id)}
                      menu={
                        <>
                          <DropdownMenuItem
                            onClick={() => onOpenScrcpy(item.adbAddress)}
                          >
                            <MonitorSmartphone />在 scrcpy 标签配置投屏
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => onOpenAdb(item.adbAddress)}
                          >
                            <Terminal />在 ADB 标签操作
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() =>
                              void copyText(
                                item.scrcpyCommand,
                                " scrcpy 投屏命令"
                              )
                            }
                          >
                            <Copy />
                            复制 scrcpy 命令
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() =>
                              void copyText(item.adbCommand, " ADB 连接命令")
                            }
                          >
                            <Copy />
                            复制 adb 命令
                          </DropdownMenuItem>
                        </>
                      }
                    >
                      <Play />
                      启动投屏
                    </SplitButton>
                  ) : null}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setLogId(item.id)}
                  >
                    <FileText />
                    日志
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => setRemoveId(item.id)}
                    aria-label={`删除 ${item.name}`}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>新建 / 启动 Redroid 容器</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="redroid-id">
                容器编号（1–10，端口 5554+编号）
              </Label>
              <Input
                id="redroid-id"
                type="number"
                min={1}
                max={10}
                value={newId}
                onChange={(e) => setNewId(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="redroid-width">宽度</Label>
              <Input
                id="redroid-width"
                type="number"
                value={width}
                onChange={(e) => setWidth(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="redroid-height">高度</Label>
              <Input
                id="redroid-height"
                type="number"
                value={height}
                onChange={(e) => setHeight(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="redroid-dpi">DPI</Label>
              <Input
                id="redroid-dpi"
                type="number"
                value={dpi}
                onChange={(e) => setDpi(e.target.value)}
              />
            </div>
            <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 sm:col-span-2">
              <div>
                <Label htmlFor="redroid-create-autostart">
                  开机自启（--restart=unless-stopped）
                </Label>
                <p className="text-xs text-muted-foreground">
                  随 Lima VM 启动自动拉起，并在异常退出后自动重启
                </p>
              </div>
              <Switch
                id="redroid-create-autostart"
                checked={createAutoStart}
                onCheckedChange={setCreateAutoStart}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              取消
            </Button>
            <Button disabled={busy} onClick={() => void handleStartCustom()}>
              创建并启动
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={removeId !== null}
        onOpenChange={(open) => {
          if (!open) setRemoveId(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除容器 redroid-{removeId}？</AlertDialogTitle>
            <AlertDialogDescription>
              将强制停止并移除该 Docker 容器，但会保留 VM 内的用户数据目录
              （/var/lib/redroid/data-{removeId}）。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (removeId !== null) {
                  actionMutation.mutate({ action: "remove", id: removeId })
                  setRemoveId(null)
                }
              }}
            >
              删除容器
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog
        open={logId !== null}
        onOpenChange={(open) => {
          if (!open) setLogId(null)
        }}
      >
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>容器日志：redroid-{logId}</DialogTitle>
          </DialogHeader>
          {logsQuery.isPending ? (
            <Skeleton className="h-64" />
          ) : (
            <pre className="max-h-96 overflow-auto rounded-md border bg-subtle/40 p-3 font-mono text-xs whitespace-pre-wrap">
              {logsQuery.data?.text ?? logsQuery.error?.message ?? "暂无日志"}
            </pre>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
