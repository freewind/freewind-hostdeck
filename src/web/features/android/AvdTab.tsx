import { SplitButton } from "@freewind-ui/components/split-button"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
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
import { formatBytes } from "@shared/format"
import {
  FileText,
  Info,
  MonitorSmartphone,
  Play,
  Plus,
  Square,
  Terminal,
} from "lucide-react"
import { useState } from "react"
import {
  useAndroidAvdAction,
  useAndroidAvdLogs,
  useAndroidAvds,
  useCreateAndroidAvd,
} from "./queries"

type AvdTabProps = {
  onOpenAdb: (serial: string) => void
  onOpenScrcpy: (serial: string) => void
}

export const AvdTab = ({ onOpenAdb, onOpenScrcpy }: AvdTabProps) => {
  const query = useAndroidAvds()
  const actionMutation = useAndroidAvdAction()
  const createMutation = useCreateAndroidAvd()
  const [createOpen, setCreateOpen] = useState(false)
  const [logName, setLogName] = useState<string | null>(null)
  const logsQuery = useAndroidAvdLogs(logName)

  const [name, setName] = useState("Light_3")
  const [cores, setCores] = useState("2")
  const [ramMb, setRamMb] = useState("1536")
  const [width, setWidth] = useState("720")
  const [height, setHeight] = useState("1280")
  const [dpi, setDpi] = useState("320")

  const busy = actionMutation.isPending || createMutation.isPending

  const handleCreate = async () => {
    await createMutation.mutateAsync({
      name: name.trim(),
      cores: Number.parseInt(cores, 10) || 2,
      ramMb: Number.parseInt(ramMb, 10) || 1536,
      width: Number.parseInt(width, 10) || 720,
      height: Number.parseInt(height, 10) || 1280,
      dpi: Number.parseInt(dpi, 10) || 320,
    })
    setCreateOpen(false)
  }

  if (query.error) {
    return (
      <Alert variant="destructive">
        <AlertTitle>读取 AVD 列表失败</AlertTitle>
        <AlertDescription>{query.error.message}</AlertDescription>
      </Alert>
    )
  }

  if (query.isPending) {
    return (
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Skeleton className="h-36" />
        <Skeleton className="h-36" />
      </div>
    )
  }

  const data = query.data
  if (!data) return null

  return (
    <div className="flex flex-col gap-3">
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-2 pt-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge variant={data.accelAvailable ? "default" : "destructive"}>
              {data.accelAvailable ? "Hypervisor 加速已就绪" : "加速不可用"}
            </Badge>
            <span className="text-xs text-muted-foreground">
              {data.accelDetail}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => actionMutation.mutate({ action: "stop-all" })}
            >
              <Square />
              全部停止
            </Button>
            <Button
              size="sm"
              disabled={busy || data.availableSystemImages.length === 0}
              onClick={() => setCreateOpen(true)}
            >
              <Plus />
              新建轻量 AVD
            </Button>
          </div>
        </CardContent>
      </Card>

      <Alert>
        <Info className="size-4" />
        <AlertTitle>本机 AMDVirt 兼容与排查提示</AlertTitle>
        <AlertDescription className="flex flex-col gap-1 text-xs">
          <span>
            已默认附加 <code className="font-mono">-no-snapshot-load</code>
            ，规避 Quick Boot 快照恢复卡死（VMX exit 13 /{" "}
            <code className="font-mono">INVD</code>）及无头/带窗口切换导致的
            renderer 冲突。
          </span>
          <span>
            优先使用「启动」（带窗口，实测 11–16 秒就绪）；「无头启动」偶发{" "}
            <code className="font-mono">QEMU2 CPU0</code> 卡在{" "}
            <code className="font-mono">hv_vmx_vcpu_run</code> 超过 15 秒触发{" "}
            <code className="font-mono">HangDetector</code> 强杀（exit 139 /{" "}
            <code className="font-mono">SIGSEGV</code>），重试即可。
          </span>
          <span>
            当前 <code className="font-mono">AMDVirt 0.1.0</code>（
            <code className="font-mono">84c6a491</code>
            ）已含 PKU/OSPKE 隐藏补丁，可跑 Android 15；深挖内核卡死可在
            OpenCore <code className="font-mono">boot-args</code> 试{" "}
            <code className="font-mono">amdvirt_lazypin=0</code> 或{" "}
            <code className="font-mono">amdvirt_loglevel=5</code>。
          </span>
        </AlertDescription>
      </Alert>

      {data.avds.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>暂无 Android AVD</EmptyTitle>
            <EmptyDescription>
              点击右上角「新建轻量 AVD」即可创建基于 Hypervisor.Framework
              的硬件加速虚拟机。
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {data.avds.map((avd) => (
            <Card key={avd.name} className="min-w-0">
              <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <CardTitle className="truncate text-base">
                    {avd.displayName}
                  </CardTitle>
                  <SplitButton
                    size="sm"
                    variant={avd.running ? "default" : "secondary"}
                    disabled={busy}
                    menuClassName="w-max min-w-28"
                    menuAriaLabel={`切换 AVD ${avd.displayName} 状态`}
                    menu={
                      avd.running ? (
                        <DropdownMenuItem
                          variant="destructive"
                          onClick={() =>
                            actionMutation.mutate({
                              action: "stop",
                              name: avd.name,
                            })
                          }
                        >
                          <Square />
                          停止
                        </DropdownMenuItem>
                      ) : (
                        <>
                          <DropdownMenuItem
                            onClick={() =>
                              actionMutation.mutate({
                                action: "start",
                                name: avd.name,
                              })
                            }
                          >
                            <Play />
                            启动
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() =>
                              actionMutation.mutate({
                                action: "start",
                                name: avd.name,
                                headless: true,
                              })
                            }
                          >
                            <Terminal />
                            无头启动
                          </DropdownMenuItem>
                        </>
                      )
                    }
                  >
                    {avd.running
                      ? avd.bootCompleted
                        ? "已就绪"
                        : "启动中"
                      : "已停止"}
                  </SplitButton>
                </div>
                {avd.apiLevel ? (
                  <Badge variant="outline">
                    API {avd.apiLevel} · {avd.abi ?? "?"}
                  </Badge>
                ) : null}
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-3">
                  <div>
                    <span className="text-muted-foreground">规格：</span>
                    <span className="font-medium">
                      {avd.cores ?? "?"}C / {avd.ramMb ?? "?"} MB
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">分辨率：</span>
                    <span className="font-medium">
                      {avd.width && avd.height
                        ? `${avd.width}×${avd.height}`
                        : "未知"}
                      {avd.dpi ? ` (${avd.dpi})` : ""}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">GPU：</span>
                    <span className="font-medium">{avd.gpuMode ?? "auto"}</span>
                  </div>
                  {avd.running ? (
                    <>
                      <div>
                        <span className="text-muted-foreground">Serial：</span>
                        <span className="font-medium">
                          {avd.serial ?? "未知"}
                        </span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">PID：</span>
                        <span className="font-medium">{avd.pid ?? "未知"}</span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">
                          RSS 内存：
                        </span>
                        <span className="font-medium">
                          {avd.rssBytes !== null
                            ? formatBytes(avd.rssBytes)
                            : "未知"}
                        </span>
                      </div>
                    </>
                  ) : null}
                </div>

                <div className="flex flex-wrap gap-2">
                  {avd.running && avd.serial ? (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onOpenAdb(avd.serial ?? "")}
                      >
                        <Terminal />
                        ADB
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onOpenScrcpy(avd.serial ?? "")}
                      >
                        <MonitorSmartphone />
                        投屏
                      </Button>
                    </>
                  ) : null}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setLogName(avd.name)}
                  >
                    <FileText />
                    查看日志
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
            <DialogTitle>新建轻量 Android AVD</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="avd-name">实例名称</Label>
              <Input
                id="avd-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如 Light_3"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="avd-cores">CPU 核数</Label>
              <Input
                id="avd-cores"
                type="number"
                value={cores}
                onChange={(e) => setCores(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="avd-ram">内存 (MB)</Label>
              <Input
                id="avd-ram"
                type="number"
                value={ramMb}
                onChange={(e) => setRamMb(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="avd-width">宽度</Label>
              <Input
                id="avd-width"
                type="number"
                value={width}
                onChange={(e) => setWidth(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="avd-height">高度</Label>
              <Input
                id="avd-height"
                type="number"
                value={height}
                onChange={(e) => setHeight(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="avd-dpi">DPI</Label>
              <Input
                id="avd-dpi"
                type="number"
                value={dpi}
                onChange={(e) => setDpi(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              取消
            </Button>
            <Button
              disabled={busy || !name.trim()}
              onClick={() => void handleCreate()}
            >
              创建
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={logName !== null}
        onOpenChange={(open) => {
          if (!open) setLogName(null)
        }}
      >
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>AVD 日志：{logName}</DialogTitle>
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
