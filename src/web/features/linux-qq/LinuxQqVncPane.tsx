import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import RFB from "@novnc/novnc"
import { buildLinuxQqVncWsUrl } from "@shared/client-api"
import { Maximize2, Plug, PlugZap, RefreshCw } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"

type ConnState = "disconnected" | "connecting" | "connected"

export const LinuxQqVncPane = ({
  name,
  running,
  vncPort,
  autoConnect = true,
}: {
  name: string
  running: boolean
  vncPort: number | null
  autoConnect?: boolean
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const rfbRef = useRef<RFB | null>(null)
  const [connState, setConnState] = useState<ConnState>("disconnected")
  const [connError, setConnError] = useState<string | null>(null)
  const [scaleViewport, setScaleViewport] = useState(true)
  const scaleViewportRef = useRef(scaleViewport)
  scaleViewportRef.current = scaleViewport

  const disconnect = useCallback(() => {
    const rfb = rfbRef.current
    rfbRef.current = null
    if (rfb) {
      try {
        rfb.disconnect()
      } catch {
        // 忽略重复断开异常
      }
    }
    setConnState("disconnected")
  }, [])

  const connect = useCallback(() => {
    if (!running || !vncPort) return
    const target = containerRef.current
    if (!target) return
    disconnect()
    setConnError(null)
    setConnState("connecting")

    const wsUrl = buildLinuxQqVncWsUrl(name)
    const rfb = new RFB(target, wsUrl, {
      shared: true,
      wsProtocols: ["binary"],
    })
    rfb.scaleViewport = scaleViewportRef.current
    rfb.clipViewport = false

    rfb.addEventListener("connect", () => {
      setConnState("connected")
      setConnError(null)
      rfb.focus()
    })
    rfb.addEventListener("disconnect", (event) => {
      rfbRef.current = null
      setConnState("disconnected")
      if (!event.detail.clean) {
        setConnError(
          "VNC 连接意外断开，请确认目标容器仍在运行且目标主机可连接后重试。"
        )
      }
    })
    rfbRef.current = rfb
  }, [disconnect, name, running, vncPort])

  useEffect(() => {
    if (rfbRef.current) {
      rfbRef.current.scaleViewport = scaleViewport
    }
  }, [scaleViewport])

  useEffect(() => {
    if (autoConnect && running && vncPort) {
      connect()
    }
    return () => {
      disconnect()
    }
  }, [autoConnect, connect, disconnect, running, vncPort])

  const toggleFullscreen = async () => {
    const el = containerRef.current
    if (!el) return
    if (document.fullscreenElement === el) {
      await document.exitFullscreen()
    } else {
      await el.requestFullscreen()
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Badge
          variant={
            connState === "connected"
              ? "default"
              : connState === "connecting"
                ? "secondary"
                : "outline"
          }
        >
          {connState === "connected"
            ? "实时已连接"
            : connState === "connecting"
              ? "连接中..."
              : "未连接"}
        </Badge>
        {vncPort ? (
          <span className="font-mono text-muted-foreground">
            127.0.0.1:{vncPort}
          </span>
        ) : null}
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setScaleViewport((prev) => !prev)}
          >
            {scaleViewport ? "自适应缩放" : "原始像素"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void toggleFullscreen()}
            disabled={connState !== "connected"}
          >
            <Maximize2 className="size-3.5" />
            全屏
          </Button>
          {connState === "connected" ? (
            <Button size="sm" variant="outline" onClick={disconnect}>
              <Plug className="size-3.5" />
              断开
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              disabled={!running || !vncPort}
              onClick={connect}
            >
              {connState === "connecting" ? (
                <RefreshCw className="size-3.5 animate-spin" />
              ) : (
                <PlugZap className="size-3.5" />
              )}
              连接画面
            </Button>
          )}
        </div>
      </div>

      {connError ? (
        <Alert variant="destructive">
          <AlertTitle>实时画面未连接</AlertTitle>
          <AlertDescription className="text-xs">{connError}</AlertDescription>
        </Alert>
      ) : null}

      <div
        ref={containerRef}
        className="relative flex min-h-[320px] flex-1 items-center justify-center overflow-hidden rounded-md border bg-black"
      >
        {connState !== "connected" ? (
          <div className="pointer-events-none px-4 text-center text-xs text-muted-foreground">
            {!running
              ? "容器当前未运行，请先点击启动。"
              : !vncPort
                ? "未检测到仅绑定 127.0.0.1 的 VNC 端口。"
                : connState === "connecting"
                  ? "正在建立 WebSocket 画面通道..."
                  : "点击「连接画面」查看并直接操作官方 Linux QQ"}
          </div>
        ) : null}
      </div>
    </div>
  )
}
