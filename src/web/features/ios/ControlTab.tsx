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
import { Label } from "@freewind-ui/primitives/label"
import { Textarea } from "@freewind-ui/primitives/textarea"
import type { IosControlActionBody, IosDevice } from "@shared/api-contract"
import {
  BellRing,
  ExternalLink,
  Monitor,
  Play,
  Power,
  RefreshCw,
  RotateCcw,
  Shield,
  Sparkles,
  Square,
} from "lucide-react"
import { useState } from "react"
import {
  useIosControlAction,
  useIosVncAction,
  useIosVncStatus,
} from "./queries"

type ControlTabProps = {
  device: IosDevice
}

type ConfirmPowerAction = {
  action: "sbreload" | "uicache" | "ldrestart" | "reboot"
  title: string
  description: string
  confirmLabel: string
}

const POWER_ACTIONS: readonly ConfirmPowerAction[] = [
  {
    action: "sbreload",
    title: "注销桌面（Respring）",
    description: "重启 SpringBoard 界面，数秒内恢复，不丢失越狱状态。",
    confirmLabel: "执行注销",
  },
  {
    action: "uicache",
    title: "重建图标缓存（uicache -a）",
    description:
      "刷新桌面与系统应用图标缓存，适用于新装/卸载越狱应用后图标异常。",
    confirmLabel: "重建缓存",
  },
  {
    action: "ldrestart",
    title: "软重启用户空间（ldrestart）",
    description: "重启几乎全部用户态守护进程并保留越狱状态，SSH 会短暂断开。",
    confirmLabel: "执行软重启",
  },
  {
    action: "reboot",
    title: "完整重启设备（reboot）",
    description:
      "设备将立即关机并重启。注意：半越狱设备（如 Dopamine / Chimera）重启后需在设备上重新点击越狱恢复 SSH。",
    confirmLabel: "确认重启设备",
  },
]

const QUICK_URLS = [
  { label: "Sileo", url: "sileo://" },
  { label: "设置 · Wi-Fi", url: "App-Prefs:WIFI" },
  { label: "设置 · 通用", url: "App-Prefs:General" },
  { label: "设置 · 电池", url: "App-Prefs:BATTERY_USAGE" },
  { label: "Safari", url: "https://example.com" },
]

export const ControlTab = ({ device }: ControlTabProps) => {
  const controlMutation = useIosControlAction(device.id)
  const vncStatusQuery = useIosVncStatus(device.id, device.vncEngine !== "none")
  const vncAction = useIosVncAction(device.id)
  const [confirmAction, setConfirmAction] = useState<ConfirmPowerAction | null>(
    null
  )
  const [lastOutput, setLastOutput] = useState<string | null>(null)

  const [alertTitle, setAlertTitle] = useState("来自 HostDeck 的通知")
  const [alertBody, setAlertBody] = useState("")
  const [alertButton, setAlertButton] = useState("知道了")
  const [alertTimeout, setAlertTimeout] = useState("15")

  const [targetUrl, setTargetUrl] = useState("sileo://")
  const [bundleId, setBundleId] = useState("com.apple.Preferences")

  const execute = async (body: IosControlActionBody) => {
    const res = await controlMutation.mutateAsync(body)
    setLastOutput(res.output || res.message)
  }

  return (
    <div className="space-y-4">
      {/* 电源与越狱核心控制 */}
      {device.vncEngine !== "none" && device.vncPort ? (
        <Card size="sm">
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="flex flex-wrap items-center gap-2 text-sm">
                  <Monitor className="size-4" />
                  VNC 服务控制（{device.vncEngine}）
                  {vncStatusQuery.data?.tcpReachable ? (
                    <Badge variant="default">在线 :{device.vncPort}</Badge>
                  ) : vncStatusQuery.data ? (
                    <Badge variant="destructive">未连通</Badge>
                  ) : null}
                </CardTitle>
                <CardDescription className="font-mono text-xs">
                  {vncStatusQuery.data?.rfbBanner ?? "RFB"} ·{" "}
                  {vncStatusQuery.data?.launchdLabel ?? "—"}
                  {vncStatusQuery.data?.processPid
                    ? ` · PID ${vncStatusQuery.data.processPid}`
                    : ""}
                </CardDescription>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={vncAction.isPending}
                  onClick={() =>
                    void vncAction.mutateAsync({ action: "start" })
                  }
                >
                  <Play aria-hidden="true" />
                  启动
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={vncAction.isPending}
                  onClick={() =>
                    void vncAction.mutateAsync({ action: "restart" })
                  }
                >
                  <RotateCcw aria-hidden="true" />
                  重启
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={vncAction.isPending}
                  onClick={() => void vncAction.mutateAsync({ action: "stop" })}
                >
                  <Square aria-hidden="true" />
                  停止
                </Button>
              </div>
            </div>
          </CardHeader>
        </Card>
      ) : null}

      <Card size="sm">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Power className="size-4" />
            电源与越狱维护
          </CardTitle>
          <CardDescription>
            所有会中断界面或连接的操作都需要二次确认。
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <Button
            variant="outline"
            disabled={controlMutation.isPending}
            onClick={() => setConfirmAction(POWER_ACTIONS[0] ?? null)}
          >
            <RefreshCw aria-hidden="true" />
            注销桌面
          </Button>
          <Button
            variant="outline"
            disabled={controlMutation.isPending}
            onClick={() => setConfirmAction(POWER_ACTIONS[1] ?? null)}
          >
            <Sparkles aria-hidden="true" />
            重建图标缓存
          </Button>
          <Button
            variant="outline"
            disabled={controlMutation.isPending}
            onClick={() => setConfirmAction(POWER_ACTIONS[2] ?? null)}
          >
            <RotateCcw aria-hidden="true" />
            软重启用户空间
          </Button>
          <Button
            variant="destructive"
            disabled={controlMutation.isPending}
            onClick={() => setConfirmAction(POWER_ACTIONS[3] ?? null)}
          >
            <Power aria-hidden="true" />
            重启设备
          </Button>
          <Button
            variant="secondary"
            disabled={controlMutation.isPending}
            onClick={() => void execute({ action: "trustcache-info" })}
          >
            <Shield aria-hidden="true" />
            TrustCache
          </Button>
        </CardContent>
      </Card>

      {/* 原生系统弹窗与远程拉起 */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card size="sm">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <BellRing className="size-4" />
              向屏幕发送原生弹窗（uialert）
            </CardTitle>
            <CardDescription>
              直接调用越狱环境的 uialert 在 iPad 屏幕上显示系统级弹窗提醒。
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="ios-alert-title">标题</Label>
              <Input
                id="ios-alert-title"
                value={alertTitle}
                onChange={(e) => setAlertTitle(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ios-alert-body">内容</Label>
              <Textarea
                id="ios-alert-body"
                value={alertBody}
                onChange={(e) => setAlertBody(e.target.value)}
                placeholder="输入要显示在设备屏幕上的正文…"
                rows={2}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="ios-alert-btn">按钮文字</Label>
                <Input
                  id="ios-alert-btn"
                  value={alertButton}
                  onChange={(e) => setAlertButton(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ios-alert-timeout">自动关闭（秒）</Label>
                <Input
                  id="ios-alert-timeout"
                  value={alertTimeout}
                  onChange={(e) => setAlertTimeout(e.target.value)}
                  className="font-mono"
                />
              </div>
            </div>
            <Button
              disabled={controlMutation.isPending || !alertTitle.trim()}
              onClick={() =>
                void execute({
                  action: "uialert",
                  title: alertTitle.trim(),
                  body: alertBody.trim() || undefined,
                  primaryButton: alertButton.trim() || undefined,
                  timeoutSec: Math.max(
                    1,
                    Math.min(300, Number.parseInt(alertTimeout, 10) || 15)
                  ),
                })
              }
            >
              <BellRing aria-hidden="true" />
              发送弹窗
            </Button>
          </CardContent>
        </Card>

        <Card size="sm">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <ExternalLink className="size-4" />
              远程打开 URL / 启动应用（uiopen）
            </CardTitle>
            <CardDescription>
              直接调起网页、URL Scheme 或任意已安装 App 的 Bundle ID。
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="ios-open-url">URL 或 Scheme</Label>
              <div className="flex gap-2">
                <Input
                  id="ios-open-url"
                  value={targetUrl}
                  onChange={(e) => setTargetUrl(e.target.value)}
                  placeholder="https://... 或 sileo://"
                  className="font-mono"
                />
                <Button
                  disabled={controlMutation.isPending || !targetUrl.trim()}
                  onClick={() =>
                    void execute({
                      action: "open-url",
                      url: targetUrl.trim(),
                    })
                  }
                >
                  打开
                </Button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_URLS.map((item) => (
                  <Button
                    key={item.url}
                    size="sm"
                    variant="outline"
                    disabled={controlMutation.isPending}
                    onClick={() => {
                      setTargetUrl(item.url)
                      void execute({ action: "open-url", url: item.url })
                    }}
                  >
                    {item.label}
                  </Button>
                ))}
              </div>
            </div>

            <div className="space-y-2 border-t pt-3">
              <Label htmlFor="ios-open-bundle">Bundle ID 启动应用</Label>
              <div className="flex gap-2">
                <Input
                  id="ios-open-bundle"
                  value={bundleId}
                  onChange={(e) => setBundleId(e.target.value)}
                  placeholder="com.apple.Preferences"
                  className="font-mono"
                />
                <Button
                  variant="outline"
                  disabled={controlMutation.isPending || !bundleId.trim()}
                  onClick={() =>
                    void execute({
                      action: "open-bundle",
                      bundleId: bundleId.trim(),
                    })
                  }
                >
                  启动
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 最近执行输出 */}
      {lastOutput ? (
        <Card size="sm">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              最近控制输出
            </CardTitle>
          </CardHeader>
          <CardContent>
            <pre className="max-h-64 overflow-auto rounded-md bg-subtle p-3 font-mono text-xs whitespace-pre-wrap break-all">
              {lastOutput}
            </pre>
          </CardContent>
        </Card>
      ) : null}

      <AlertDialog
        open={confirmAction !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmAction(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              确认对 {device.name} 执行「{confirmAction?.title}」？
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmAction?.description}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirmAction) {
                  void execute({ action: confirmAction.action })
                }
                setConfirmAction(null)
              }}
            >
              {confirmAction?.confirmLabel ?? "确认执行"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
