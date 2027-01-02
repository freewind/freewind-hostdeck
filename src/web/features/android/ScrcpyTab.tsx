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
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Input } from "@freewind-ui/primitives/input"
import { Label } from "@freewind-ui/primitives/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { Switch } from "@freewind-ui/primitives/switch"
import type { AndroidScrcpyStartBody } from "@shared/api-contract"
import { formatBytes } from "@shared/format"
import {
  Copy,
  FileText,
  MonitorSmartphone,
  Play,
  RefreshCw,
  Square,
  Terminal,
} from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { toast } from "sonner"
import {
  useAndroidAdbConnection,
  useAndroidScrcpyLogs,
  useAndroidScrcpyStatus,
  useStartAndroidScrcpy,
  useStopAndroidScrcpy,
} from "./queries"
import { RemoteImeInputBar } from "./RemoteImeInputBar"

const copyText = async (text: string, label: string) => {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(`已复制${label}`)
  } catch {
    toast.error("复制失败，请检查剪贴板权限")
  }
}

type ScrcpyTabProps = {
  selectedSerial: string | null
  scrcpyHostId?: string
  scrcpyHostName?: string | null
  targetHostAdbAddress?: string | null
  onSelectSerial: (serial: string | null) => void
  onOpenAdb: (serial: string) => void
}

export const ScrcpyTab = ({
  selectedSerial,
  scrcpyHostId,
  scrcpyHostName = null,
  targetHostAdbAddress = null,
  onSelectSerial,
  onOpenAdb,
}: ScrcpyTabProps) => {
  const statusQuery = useAndroidScrcpyStatus(true, scrcpyHostId)
  const startMutation = useStartAndroidScrcpy(scrcpyHostId)
  const stopMutation = useStopAndroidScrcpy(scrcpyHostId)
  const hostConnMutation = useAndroidAdbConnection(scrcpyHostId)

  const [stayAwake, setStayAwake] = useState(true)
  const [turnScreenOff, setTurnScreenOff] = useState(false)
  const [noAudio, setNoAudio] = useState(false)
  const [powerOffOnClose, setPowerOffOnClose] = useState(false)
  const [alwaysOnTop, setAlwaysOnTop] = useState(false)
  const [windowBorderless, setWindowBorderless] = useState(false)
  const [maxSize, setMaxSize] = useState<string>("none")
  const [maxFps, setMaxFps] = useState<string>("none")
  const [videoBitRate, setVideoBitRate] = useState<string>("none")
  const [videoCodec, setVideoCodec] = useState<string>("none")
  const [keyboard, setKeyboard] = useState<string>("uhid")
  const [windowTitle, setWindowTitle] = useState("")
  const [extraArgs, setExtraArgs] = useState("")

  const [logTarget, setLogTarget] = useState<string | null>(null)
  const logsQuery = useAndroidScrcpyLogs(logTarget, scrcpyHostId)
  const [confirmStopAll, setConfirmStopAll] = useState(false)

  const data = statusQuery.data
  const onlineDevices = (data?.devices ?? []).filter(
    (item) => item.state === "device"
  )
  const targetAddressConnected = targetHostAdbAddress
    ? onlineDevices.some((item) => item.serial === targetHostAdbAddress)
    : false

  useEffect(() => {
    if (!onlineDevices.length) return
    const valid = selectedSerial
      ? onlineDevices.some((item) => item.serial === selectedSerial)
      : false
    if (!valid) {
      const preferred =
        targetHostAdbAddress &&
        onlineDevices.some((item) => item.serial === targetHostAdbAddress)
          ? targetHostAdbAddress
          : (onlineDevices[0]?.serial ?? null)
      onSelectSerial(preferred)
    }
  }, [onlineDevices, selectedSerial, targetHostAdbAddress, onSelectSerial])

  const targetSerial =
    selectedSerial && onlineDevices.some((d) => d.serial === selectedSerial)
      ? selectedSerial
      : targetHostAdbAddress &&
          onlineDevices.some((d) => d.serial === targetHostAdbAddress)
        ? targetHostAdbAddress
        : (onlineDevices[0]?.serial ?? "")

  const payload = useMemo<AndroidScrcpyStartBody>(
    () => ({
      serial: targetSerial || undefined,
      stayAwake,
      turnScreenOff,
      noAudio,
      powerOffOnClose,
      alwaysOnTop,
      windowBorderless,
      maxSize: maxSize === "none" ? null : Number.parseInt(maxSize, 10),
      maxFps: maxFps === "none" ? null : Number.parseInt(maxFps, 10),
      videoBitRate: videoBitRate === "none" ? null : videoBitRate,
      videoCodec:
        videoCodec === "h264" ||
        videoCodec === "h265" ||
        videoCodec === "av1" ||
        videoCodec === "vp8" ||
        videoCodec === "vp9"
          ? videoCodec
          : null,
      keyboard:
        keyboard === "sdk" || keyboard === "uhid" || keyboard === "aoa"
          ? keyboard
          : null,
      windowTitle: windowTitle.trim() || null,
      extraArgs: extraArgs.trim(),
    }),
    [
      targetSerial,
      stayAwake,
      turnScreenOff,
      noAudio,
      powerOffOnClose,
      alwaysOnTop,
      windowBorderless,
      maxSize,
      maxFps,
      videoBitRate,
      videoCodec,
      keyboard,
      windowTitle,
      extraArgs,
    ]
  )

  const commandPreview = useMemo(() => {
    const parts = ["scrcpy"]
    if (payload.serial) parts.push("-s", payload.serial)
    if (payload.stayAwake) parts.push("--stay-awake")
    if (payload.turnScreenOff) parts.push("--turn-screen-off")
    if (payload.noAudio) parts.push("--no-audio")
    if (payload.powerOffOnClose) parts.push("--power-off-on-close")
    if (payload.alwaysOnTop) parts.push("--always-on-top")
    if (payload.windowBorderless) parts.push("--window-borderless")
    if (payload.maxSize) parts.push(`--max-size=${payload.maxSize}`)
    if (payload.maxFps) parts.push(`--max-fps=${payload.maxFps}`)
    if (payload.videoBitRate)
      parts.push(`--video-bit-rate=${payload.videoBitRate}`)
    if (payload.videoCodec) parts.push(`--video-codec=${payload.videoCodec}`)
    if (payload.keyboard) parts.push(`--keyboard=${payload.keyboard}`)
    if (payload.windowTitle) {
      parts.push(`--window-title=${JSON.stringify(payload.windowTitle)}`)
    }
    if (payload.extraArgs) parts.push(payload.extraArgs)
    return parts.join(" ")
  }, [payload])

  const connectTargetAndMaybeStart = async (startAfter: boolean) => {
    if (!targetHostAdbAddress) return
    try {
      await hostConnMutation.mutateAsync({
        action: "connect",
        address: targetHostAdbAddress,
      })
      onSelectSerial(targetHostAdbAddress)
      await statusQuery.refetch()
      if (startAfter) {
        startMutation.mutate({ ...payload, serial: targetHostAdbAddress })
      }
    } catch {
      // 错误已由 mutation 的 onError 提示
    }
  }

  if (statusQuery.error) {
    return (
      <Alert variant="destructive">
        <AlertTitle>读取 scrcpy 状态失败</AlertTitle>
        <AlertDescription>{statusQuery.error.message}</AlertDescription>
      </Alert>
    )
  }

  if (statusQuery.isPending) {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-32" />
        <Skeleton className="h-56" />
      </div>
    )
  }

  if (!data) return null

  const deviceBySerial = new Map(data.devices.map((d) => [d.serial, d]))
  const activeSerials = new Set(
    data.sessions.map((s) => s.serial).filter(Boolean)
  )

  return (
    <div className="flex flex-col gap-3">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="text-base">scrcpy 运行状态</CardTitle>
            <Badge variant={data.scrcpyInstalled ? "default" : "destructive"}>
              {data.scrcpyInstalled
                ? `scrcpy ${data.scrcpyVersion ?? "已安装"}`
                : "未安装 scrcpy"}
            </Badge>
            <Badge variant="outline">活跃会话 {data.sessions.length}</Badge>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={statusQuery.isFetching}
              onClick={() => void statusQuery.refetch()}
            >
              <RefreshCw />
              刷新
            </Button>
            {data.sessions.length > 0 ? (
              <Button
                size="sm"
                variant="destructive"
                disabled={stopMutation.isPending}
                onClick={() => setConfirmStopAll(true)}
              >
                <Square />
                全部停止
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {targetHostAdbAddress ? (
            <p className="text-xs text-muted-foreground">
              通过主控端 {scrcpyHostName ?? "本机"} 发起投屏 · 目标手机 ADB{" "}
              <span className="font-mono">{targetHostAdbAddress}</span>
            </p>
          ) : null}
          {targetHostAdbAddress && !targetAddressConnected ? (
            <Alert>
              <AlertTitle>主控端尚未连接此手机的无线 ADB</AlertTitle>
              <AlertDescription className="flex flex-col gap-2 text-xs">
                <span>
                  先在 {scrcpyHostName ?? "主控端"} 执行{" "}
                  <code className="font-mono">
                    adb connect {targetHostAdbAddress}
                  </code>{" "}
                  即可直接投屏操作这台手机。
                </span>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={hostConnMutation.isPending}
                    onClick={() => void connectTargetAndMaybeStart(false)}
                  >
                    连接 {targetHostAdbAddress}
                  </Button>
                  <Button
                    size="sm"
                    disabled={
                      !data.scrcpyInstalled ||
                      hostConnMutation.isPending ||
                      startMutation.isPending
                    }
                    onClick={() => void connectTargetAndMaybeStart(true)}
                  >
                    <Play />
                    连接并投屏
                  </Button>
                </div>
              </AlertDescription>
            </Alert>
          ) : null}
          {data.scrcpyPath ? (
            <p className="text-xs text-muted-foreground">
              路径：<span className="font-mono">{data.scrcpyPath}</span>
            </p>
          ) : null}

          {data.sessions.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>当前没有运行中的 scrcpy 会话</EmptyTitle>
                <EmptyDescription>
                  在下方选择目标 Android 设备并点击「启动投屏」。
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
              {data.sessions.map((session) => {
                const matchedDevice = session.serial
                  ? deviceBySerial.get(session.serial)
                  : undefined
                return (
                  <div
                    key={session.pid}
                    className="flex flex-col gap-2 rounded-lg border p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <MonitorSmartphone className="size-4 shrink-0" />
                        <span className="truncate font-mono text-sm font-medium">
                          {session.serial ?? "默认设备"}
                        </span>
                        {matchedDevice?.model ? (
                          <Badge variant="outline">{matchedDevice.model}</Badge>
                        ) : null}
                      </div>
                      <Badge variant="default">PID {session.pid}</Badge>
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span>已运行：{session.elapsed}</span>
                      <span>内存：{formatBytes(session.rssBytes)}</span>
                    </div>
                    <p className="truncate font-mono text-xs text-muted-foreground">
                      {session.command}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={stopMutation.isPending}
                        onClick={() =>
                          stopMutation.mutate({
                            action: "stop",
                            pid: session.pid,
                            force: false,
                          })
                        }
                      >
                        <Square />
                        停止投屏
                      </Button>
                      {session.logTarget ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setLogTarget(session.logTarget)}
                        >
                          <FileText />
                          查看日志
                        </Button>
                      ) : null}
                      {session.serial ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => onOpenAdb(session.serial ?? "")}
                        >
                          <Terminal />
                          ADB 操作
                        </Button>
                      ) : null}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <RemoteImeInputBar
        serial={targetSerial || null}
        directNode={Boolean(scrcpyHostId)}
      />

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">新建投屏会话</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="flex flex-col gap-1.5 sm:col-span-2 lg:col-span-3">
              <Label>目标 Android 设备</Label>
              {onlineDevices.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  当前没有在线的 ADB 设备。请先在「ADB 工具」连接设备或启动 AVD
                  / Redroid。
                </p>
              ) : (
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Select
                    value={targetSerial}
                    onValueChange={(value) => {
                      if (value) onSelectSerial(value)
                    }}
                  >
                    <SelectTrigger
                      aria-label="选择投屏设备"
                      className="sm:max-w-md"
                    >
                      <SelectValue>
                        {targetSerial
                          ? `${targetSerial}${deviceBySerial.get(targetSerial)?.model ? ` (${deviceBySerial.get(targetSerial)?.model})` : ""}`
                          : "选择设备"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {onlineDevices.map((device) => (
                        <SelectItem key={device.serial} value={device.serial}>
                          {device.serial}
                          {device.model ? ` (${device.model})` : ""}
                          {activeSerials.has(device.serial) ? " · 投屏中" : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {targetSerial ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => onOpenAdb(targetSerial)}
                    >
                      <Terminal />
                      对该设备做 ADB 操作
                    </Button>
                  ) : null}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label>最大分辨率 (--max-size)</Label>
              <Select
                value={maxSize}
                onValueChange={(val) => setMaxSize(val ?? "none")}
              >
                <SelectTrigger aria-label="最大分辨率">
                  <SelectValue>
                    {maxSize === "none" ? "不限制" : `${maxSize} px`}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">不限制</SelectItem>
                  <SelectItem value="720">720 px</SelectItem>
                  <SelectItem value="1024">1024 px</SelectItem>
                  <SelectItem value="1280">1280 px</SelectItem>
                  <SelectItem value="1600">1600 px</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label>帧率上限 (--max-fps)</Label>
              <Select
                value={maxFps}
                onValueChange={(val) => setMaxFps(val ?? "none")}
              >
                <SelectTrigger aria-label="帧率上限">
                  <SelectValue>
                    {maxFps === "none" ? "默认" : `${maxFps} fps`}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">默认</SelectItem>
                  <SelectItem value="30">30 fps</SelectItem>
                  <SelectItem value="60">60 fps</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label>视频码率 (--video-bit-rate)</Label>
              <Select
                value={videoBitRate}
                onValueChange={(val) => setVideoBitRate(val ?? "none")}
              >
                <SelectTrigger aria-label="视频码率">
                  <SelectValue>
                    {videoBitRate === "none" ? "默认 (8M)" : videoBitRate}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">默认 (8M)</SelectItem>
                  <SelectItem value="2M">2M</SelectItem>
                  <SelectItem value="4M">4M</SelectItem>
                  <SelectItem value="8M">8M</SelectItem>
                  <SelectItem value="16M">16M</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label>视频编码 (--video-codec)</Label>
              <Select
                value={videoCodec}
                onValueChange={(val) => setVideoCodec(val ?? "none")}
              >
                <SelectTrigger aria-label="视频编码">
                  <SelectValue>
                    {videoCodec === "none" ? "默认" : videoCodec}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">默认</SelectItem>
                  <SelectItem value="h264">h264（兼容推荐）</SelectItem>
                  <SelectItem value="h265">h265</SelectItem>
                  <SelectItem value="av1">av1</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label>键盘模式 (--keyboard)</Label>
              <Select
                value={keyboard}
                onValueChange={(val) => setKeyboard(val ?? "uhid")}
              >
                <SelectTrigger aria-label="键盘模式">
                  <SelectValue>
                    {keyboard === "uhid"
                      ? "uhid（默认 · 物理键盘模拟）"
                      : keyboard === "sdk"
                        ? "sdk（系统 API 注入）"
                        : keyboard}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="uhid">
                    uhid（默认 · 物理键盘模拟，无权限时自动切 sdk）
                  </SelectItem>
                  <SelectItem value="sdk">sdk（系统 API 注入）</SelectItem>
                  <SelectItem value="aoa">aoa</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="scrcpy-window-title">窗口标题（可选）</Label>
              <Input
                id="scrcpy-window-title"
                value={windowTitle}
                onChange={(e) => setWindowTitle(e.target.value)}
                placeholder="例如 小米6 / redroid-1"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs">
              <Label
                htmlFor="scrcpy-stay-awake"
                className="text-xs font-normal"
              >
                保持常亮 (--stay-awake)
              </Label>
              <Switch
                id="scrcpy-stay-awake"
                checked={stayAwake}
                onCheckedChange={setStayAwake}
              />
            </div>
            <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs">
              <Label
                htmlFor="scrcpy-turn-screen-off"
                className="text-xs font-normal"
              >
                投屏时息屏 (--turn-screen-off)
              </Label>
              <Switch
                id="scrcpy-turn-screen-off"
                checked={turnScreenOff}
                onCheckedChange={setTurnScreenOff}
              />
            </div>
            <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs">
              <Label htmlFor="scrcpy-no-audio" className="text-xs font-normal">
                禁用音频 (--no-audio)
              </Label>
              <Switch
                id="scrcpy-no-audio"
                checked={noAudio}
                onCheckedChange={setNoAudio}
              />
            </div>
            <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs">
              <Label
                htmlFor="scrcpy-power-off-on-close"
                className="text-xs font-normal"
              >
                关窗锁屏 (--power-off-on-close)
              </Label>
              <Switch
                id="scrcpy-power-off-on-close"
                checked={powerOffOnClose}
                onCheckedChange={setPowerOffOnClose}
              />
            </div>
            <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs">
              <Label
                htmlFor="scrcpy-always-on-top"
                className="text-xs font-normal"
              >
                窗口置顶 (--always-on-top)
              </Label>
              <Switch
                id="scrcpy-always-on-top"
                checked={alwaysOnTop}
                onCheckedChange={setAlwaysOnTop}
              />
            </div>
            <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs">
              <Label
                htmlFor="scrcpy-window-borderless"
                className="text-xs font-normal"
              >
                无边框 (--window-borderless)
              </Label>
              <Switch
                id="scrcpy-window-borderless"
                checked={windowBorderless}
                onCheckedChange={setWindowBorderless}
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="scrcpy-extra-args">额外自定义参数（可选）</Label>
            <Input
              id="scrcpy-extra-args"
              value={extraArgs}
              onChange={(e) => setExtraArgs(e.target.value)}
              placeholder="例如 --crop=1080:1920:0:0 --print-fps"
              className="font-mono text-xs"
            />
          </div>

          <div className="flex flex-col gap-2 rounded-md border bg-subtle/30 p-3">
            <div className="text-xs text-muted-foreground">命令预览</div>
            <code className="break-all font-mono text-xs">
              {commandPreview}
            </code>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              disabled={
                !data.scrcpyInstalled ||
                !targetSerial ||
                startMutation.isPending
              }
              onClick={() => startMutation.mutate(payload)}
            >
              <Play />
              启动投屏
            </Button>
            <Button
              variant="outline"
              onClick={() => void copyText(commandPreview, " scrcpy 命令")}
            >
              <Copy />
              复制命令
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">常用快捷键与排错</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-xs text-muted-foreground">
          <p>
            MOD 为 <code className="font-mono">⌘</code> 或{" "}
            <code className="font-mono">Option</code>：右键返回 · 中键 / MOD+H
            主页 · MOD+S 最近任务 · MOD+P 亮屏/锁屏 · MOD+O 仅关手机屏幕 · MOD+F
            全屏。
          </p>
          <p>
            Android 11 以下不支持音频转发；Redroid 12 默认缺少 opus
            编码器，建议勾选 <code className="font-mono">--no-audio</code>
            。画面黑屏可尝试切换为 <code className="font-mono">h264</code>。
          </p>
          {data.logTargets.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span>历史日志：</span>
              {data.logTargets.map((target) => (
                <Button
                  key={target}
                  size="sm"
                  variant="outline"
                  onClick={() => setLogTarget(target)}
                >
                  <FileText />
                  {target}
                </Button>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <AlertDialog open={confirmStopAll} onOpenChange={setConfirmStopAll}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              停止全部 {data.sessions.length} 个 scrcpy 会话？
            </AlertDialogTitle>
            <AlertDialogDescription>
              将向所有运行中的 scrcpy 投屏窗口发送 SIGTERM 信号。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                stopMutation.mutate({ action: "stop-all", force: false })
                setConfirmStopAll(false)
              }}
            >
              停止全部投屏
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog
        open={logTarget !== null}
        onOpenChange={(open) => {
          if (!open) setLogTarget(null)
        }}
      >
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>scrcpy 日志：{logTarget}</DialogTitle>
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
