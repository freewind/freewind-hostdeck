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
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import { Input } from "@freewind-ui/primitives/input"
import { Label } from "@freewind-ui/primitives/label"
import RFB from "@novnc/novnc"
import type { IosDevice } from "@shared/api-contract"
import { buildIosVncWsUrl } from "@shared/client-api"
import {
  ClipboardPaste,
  ExternalLink,
  Eye,
  Maximize2,
  Minimize2,
  Monitor,
  MonitorOff,
  Play,
  RefreshCw,
  RotateCcw,
  Square,
  TriangleAlert,
} from "lucide-react"
import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { toast } from "sonner"
import { useIosVncAction, useIosVncStatus } from "./queries"

type ScreenTabProps = {
  device: IosDevice
}

type ConnState = "disconnected" | "connecting" | "connected" | "auth-required"

export const ScreenTab = ({ device }: ScreenTabProps) => {
  const statusQuery = useIosVncStatus(device.id, true)
  const vncAction = useIosVncAction(device.id)

  const containerRef = useRef<HTMLDivElement>(null)
  const rfbRef = useRef<RFB | null>(null)

  // VNC 密码仅保存在当前页面内存状态中，绝不写入服务端数据库或 localStorage。
  const [password, setPassword] = useState("")
  const [connState, setConnState] = useState<ConnState>("disconnected")
  const [connError, setConnError] = useState<string | null>(null)
  const [desktopName, setDesktopName] = useState<string | null>(null)
  const [scaleViewport, setScaleViewport] = useState(true)
  const [viewOnly, setViewOnly] = useState(false)
  const isFullscreen = useSyncExternalStore(
    (onStoreChange) => {
      document.addEventListener("fullscreenchange", onStoreChange)
      return () =>
        document.removeEventListener("fullscreenchange", onStoreChange)
    },
    () =>
      containerRef.current !== null &&
      document.fullscreenElement === containerRef.current,
    () => false
  )
  const [clipboardText, setClipboardText] = useState("")
  const [confirmSvc, setConfirmSvc] = useState<"stop" | "restart" | null>(null)

  const disconnect = () => {
    const current = rfbRef.current
    rfbRef.current = null
    if (current) {
      try {
        current.disconnect()
      } catch {
        // 忽略断开异常
      }
    }
    setConnState("disconnected")
    setDesktopName(null)
  }

  useEffect(() => {
    return () => {
      if (rfbRef.current) {
        try {
          rfbRef.current.disconnect()
        } catch {
          // 忽略卸载断开异常
        }
        rfbRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    if (rfbRef.current) {
      rfbRef.current.scaleViewport = scaleViewport
    }
  }, [scaleViewport])

  useEffect(() => {
    if (rfbRef.current) {
      rfbRef.current.viewOnly = viewOnly
    }
  }, [viewOnly])

  const connect = () => {
    const target = containerRef.current
    if (!target) return
    disconnect()
    setConnError(null)
    setConnState("connecting")

    const wsUrl = buildIosVncWsUrl(device.id)
    const rfb = new RFB(target, wsUrl, {
      shared: true,
      wsProtocols: ["binary"],
      credentials: password ? { password } : undefined,
    })
    rfb.scaleViewport = scaleViewport
    rfb.viewOnly = viewOnly
    rfb.clipViewport = false

    rfb.addEventListener("connect", () => {
      setConnState("connected")
      setConnError(null)
      rfb.focus()
      toast.success(`已连接到 ${device.name} 屏幕`)
    })
    rfb.addEventListener("disconnect", (event) => {
      rfbRef.current = null
      setConnState("disconnected")
      setDesktopName(null)
      if (!event.detail.clean) {
        setConnError("连接意外断开，请确认设备已唤醒且 VNC 服务正常运行。")
      }
    })
    rfb.addEventListener("credentialsrequired", () => {
      if (password) {
        rfb.sendCredentials({ password })
      } else {
        setConnState("auth-required")
        setConnError(
          "设备要求 VNC 密码认证，请在上方输入密码后点「提交密码」。"
        )
      }
    })
    rfb.addEventListener("securityfailure", (event) => {
      const reason = event.detail.reason || "认证失败，请检查 VNC 密码"
      setConnError(reason)
      toast.error(reason)
    })
    rfb.addEventListener("desktopname", (event) => {
      setDesktopName(event.detail.name || null)
    })
    rfb.addEventListener("clipboard", (event) => {
      if (event.detail.text) {
        setClipboardText(event.detail.text)
      }
    })

    rfbRef.current = rfb
  }

  const submitCredentials = () => {
    if (!rfbRef.current || !password) return
    setConnError(null)
    rfbRef.current.sendCredentials({ password })
  }

  const toggleFullscreen = async () => {
    const el = containerRef.current
    if (!el) return
    if (document.fullscreenElement === el) {
      await document.exitFullscreen()
    } else {
      await el.requestFullscreen()
    }
  }

  const sendClipboard = () => {
    if (!rfbRef.current || !clipboardText) return
    rfbRef.current.clipboardPasteFrom(clipboardText)
    toast.success("已发送文本到设备剪贴板")
  }

  const status = statusQuery.data
  const isConfigured = device.vncEngine !== "none" && device.vncPort !== null

  return (
    <div className="space-y-4">
      {/* VNC 状态与服务控制 */}
      <Card size="sm">
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex flex-wrap items-center gap-2 text-sm">
                <Monitor className="size-4" aria-hidden="true" />
                远程屏幕控制（RFB ↔ WebSocket 透明代理）
                {status?.tcpReachable ? (
                  <Badge variant="default">
                    在线 {status.latencyMs ?? 0}ms
                  </Badge>
                ) : status ? (
                  <Badge variant="destructive">未连通</Badge>
                ) : null}
                {status?.rfbBanner ? (
                  <Badge variant="outline" className="font-mono text-[11px]">
                    {status.rfbBanner}
                  </Badge>
                ) : null}
              </CardTitle>
              <CardDescription className="font-mono text-xs">
                {isConfigured
                  ? `引擎：${device.vncEngine} · ${device.host}:${device.vncPort}${status?.processPid ? ` · PID ${status.processPid}` : ""}${status?.launchdLabel ? ` · ${status.launchdLabel}` : ""}`
                  : "未配置 VNC 端口与引擎，请在「总览 → 编辑设备」中配置。"}
              </CardDescription>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {status?.webUrl ? (
                <Button
                  size="sm"
                  variant="outline"
                  render={
                    <a href={status.webUrl} target="_blank" rel="noreferrer" />
                  }
                >
                  <ExternalLink aria-hidden="true" />
                  直连 noVNC ({status.webPort})
                </Button>
              ) : null}
              {isConfigured ? (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={vncAction.isPending}
                    onClick={() =>
                      void vncAction
                        .mutateAsync({ action: "start" })
                        .then(() => statusQuery.refetch())
                    }
                  >
                    <Play aria-hidden="true" />
                    启动
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={vncAction.isPending}
                    onClick={() => setConfirmSvc("restart")}
                  >
                    <RotateCcw aria-hidden="true" />
                    重启
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={vncAction.isPending}
                    onClick={() => setConfirmSvc("stop")}
                  >
                    <Square aria-hidden="true" />
                    停止
                  </Button>
                </>
              ) : null}
              <Button
                size="icon-sm"
                variant="outline"
                aria-label="刷新 VNC 状态"
                disabled={statusQuery.isFetching}
                onClick={() => void statusQuery.refetch()}
              >
                <RefreshCw
                  className={statusQuery.isFetching ? "animate-spin" : ""}
                  aria-hidden="true"
                />
              </Button>
            </div>
          </div>
        </CardHeader>

        {isConfigured ? (
          <CardContent className="space-y-3">
            {/* 连接控制栏 */}
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-[180px] flex-1 space-y-1 sm:max-w-xs">
                <Label htmlFor="ios-vnc-pwd" className="text-xs">
                  VNC 密码（仅本次会话内存保留，不落库）
                </Label>
                <Input
                  id="ios-vnc-pwd"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="输入设备 VNC 密码"
                  autoComplete="off"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      if (connState === "auth-required") submitCredentials()
                      else if (connState === "disconnected") connect()
                    }
                  }}
                />
              </div>

              {connState === "disconnected" ? (
                <Button onClick={connect} disabled={!isConfigured}>
                  <Monitor aria-hidden="true" />
                  连接屏幕
                </Button>
              ) : connState === "auth-required" ? (
                <>
                  <Button onClick={submitCredentials} disabled={!password}>
                    提交密码
                  </Button>
                  <Button variant="outline" onClick={disconnect}>
                    断开
                  </Button>
                </>
              ) : (
                <Button variant="destructive" onClick={disconnect}>
                  <MonitorOff aria-hidden="true" />
                  断开连接
                </Button>
              )}

              <Button
                size="sm"
                variant={scaleViewport ? "secondary" : "outline"}
                onClick={() => setScaleViewport((v) => !v)}
              >
                自适应缩放
              </Button>
              <Button
                size="sm"
                variant={viewOnly ? "secondary" : "outline"}
                onClick={() => setViewOnly((v) => !v)}
              >
                <Eye aria-hidden="true" />
                {viewOnly ? "只读中" : "可控制"}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void toggleFullscreen()}
              >
                {isFullscreen ? (
                  <Minimize2 aria-hidden="true" />
                ) : (
                  <Maximize2 aria-hidden="true" />
                )}
                {isFullscreen ? "退出全屏" : "全屏"}
              </Button>
            </div>

            {/* 剪贴板透传 */}
            {connState === "connected" ? (
              <div className="flex flex-wrap items-center gap-2 border-t pt-2">
                <Input
                  size="sm"
                  value={clipboardText}
                  onChange={(e) => setClipboardText(e.target.value)}
                  placeholder="发送文本到设备剪贴板（TrollVNC 支持）"
                  className="min-w-[200px] flex-1"
                />
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!clipboardText}
                  onClick={sendClipboard}
                >
                  <ClipboardPaste aria-hidden="true" />
                  发送剪贴板
                </Button>
                {desktopName ? (
                  <Badge variant="outline" className="font-mono text-xs">
                    {desktopName}
                  </Badge>
                ) : null}
              </div>
            ) : null}

            {connError ? (
              <Alert variant="destructive">
                <TriangleAlert aria-hidden="true" />
                <AlertTitle>屏幕连接提示</AlertTitle>
                <AlertDescription>{connError}</AlertDescription>
              </Alert>
            ) : null}

            {status && !status.tcpReachable && status.error ? (
              <Alert>
                <TriangleAlert aria-hidden="true" />
                <AlertDescription className="text-xs">
                  当前 RFB 端口不可达：{status.error}。可尝试点上方「启动」拉起{" "}
                  {device.vncEngine}。
                </AlertDescription>
              </Alert>
            ) : null}

            {/* 画布容器 */}
            <div
              ref={containerRef}
              className="relative flex min-h-[420px] h-[68svh] w-full items-center justify-center overflow-hidden rounded-md border bg-zinc-950"
            >
              {connState === "disconnected" ? (
                <div className="flex flex-col items-center gap-2 p-6 text-center text-xs text-zinc-400">
                  <MonitorOff className="size-8 opacity-60" />
                  <div>
                    输入 VNC 密码并点击「连接屏幕」即可直接查看并点击控制
                  </div>
                  <div className="font-mono opacity-75">
                    代理路径：/api/ios/devices/{device.id}/vnc-ws →{" "}
                    {device.host}:{device.vncPort}
                  </div>
                </div>
              ) : connState === "connecting" ? (
                <div className="text-xs text-zinc-300">
                  正在通过 WebSocket 握手 {device.host}:{device.vncPort}…
                </div>
              ) : null}
            </div>
          </CardContent>
        ) : null}
      </Card>

      <AlertDialog
        open={confirmSvc !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmSvc(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              确认{confirmSvc === "stop" ? "停止" : "重启"} {device.name} 的{" "}
              {device.vncEngine} 服务？
            </AlertDialogTitle>
            <AlertDialogDescription>
              操作将断开当前已连接的远程屏幕会话。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const action = confirmSvc
                setConfirmSvc(null)
                if (!action) return
                disconnect()
                void vncAction
                  .mutateAsync({ action })
                  .then(() => statusQuery.refetch())
              }}
            >
              确认执行
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
