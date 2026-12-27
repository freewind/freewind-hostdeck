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
import { Checkbox } from "@freewind-ui/primitives/checkbox"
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
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@freewind-ui/primitives/tabs"
import { Textarea } from "@freewind-ui/primitives/textarea"
import type {
  AndroidAdbDevice,
  AndroidAdbShellResponse,
} from "@shared/api-contract"
import { formatBytes } from "@shared/format"
import {
  ArrowLeft,
  Battery,
  Camera,
  Copy,
  Download,
  Eraser,
  Fingerprint,
  FolderSync,
  Home,
  Layers,
  MonitorSmartphone,
  Package,
  Play,
  Plug,
  Power,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Send,
  Smartphone,
  Square,
  Terminal,
  Trash2,
  Unplug,
  Volume1,
  Volume2,
  VolumeX,
  Wifi,
} from "lucide-react"
import { useEffect, useState } from "react"
import { toast } from "sonner"
import { FingerprintTab } from "./FingerprintTab"
import {
  useAndroidAdbConnection,
  useAndroidAdbControl,
  useAndroidAdbDeviceInfo,
  useAndroidAdbDevices,
  useAndroidAdbInstall,
  useAndroidAdbLogcat,
  useAndroidAdbPackageAction,
  useAndroidAdbPackages,
  useAndroidAdbScreenshot,
  useAndroidAdbShell,
  useAndroidAdbTransfer,
} from "./queries"

const SHELL_PRESETS = [
  { label: "型号", cmd: "getprop ro.product.model" },
  { label: "Android 版本", cmd: "getprop ro.build.version.release" },
  { label: "分辨率", cmd: "wm size" },
  { label: "电池状态", cmd: "dumpsys battery" },
  { label: "前台 Activity", cmd: "dumpsys window | grep mCurrentFocus" },
  { label: "IP 地址", cmd: "ip -f inet addr show wlan0" },
  { label: "存储空间", cmd: "df -h /data" },
]

const stateBadgeVariant = (
  state: AndroidAdbDevice["state"]
): "default" | "secondary" | "destructive" | "outline" => {
  switch (state) {
    case "device":
      return "default"
    case "unauthorized":
      return "destructive"
    case "offline":
      return "secondary"
    default:
      return "outline"
  }
}

const stateLabel = (device: AndroidAdbDevice): string => {
  switch (device.state) {
    case "device":
      return "在线"
    case "unauthorized":
      return "未授权"
    case "offline":
      return "离线"
    case "recovery":
      return "Recovery"
    case "bootloader":
      return "Bootloader"
    case "sideload":
      return "Sideload"
    default:
      return device.rawState
  }
}

const transportLabel = (transport: AndroidAdbDevice["transport"]): string => {
  switch (transport) {
    case "usb":
      return "USB"
    case "tcp":
      return "TCP/IP"
    case "emulator":
      return "模拟器"
    default:
      return "未知"
  }
}

const copyText = async (text: string, label: string) => {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(`已复制${label}`)
  } catch {
    toast.error("复制失败，请检查剪贴板权限")
  }
}

type AdbTabProps = {
  selectedSerial: string | null
  onSelectSerial: (serial: string | null) => void
  onOpenScrcpy: (serial: string) => void
}

export const AdbTab = ({
  selectedSerial,
  onSelectSerial,
  onOpenScrcpy,
}: AdbTabProps) => {
  const devicesQuery = useAndroidAdbDevices()
  const connMutation = useAndroidAdbConnection()
  const shellMutation = useAndroidAdbShell()
  const controlMutation = useAndroidAdbControl()
  const screenshotMutation = useAndroidAdbScreenshot()
  const packageActionMutation = useAndroidAdbPackageAction()
  const installMutation = useAndroidAdbInstall()
  const transferMutation = useAndroidAdbTransfer()

  const [toolTab, setToolTab] = useState("control")
  const [connectAddr, setConnectAddr] = useState("127.0.0.1:5555")
  const [confirmRestartServer, setConfirmRestartServer] = useState(false)
  const [confirmReboot, setConfirmReboot] = useState<
    "system" | "bootloader" | "recovery" | null
  >(null)

  const [inputText, setInputText] = useState("")
  const [shellCmd, setShellCmd] = useState("getprop ro.product.model")
  const [shellResult, setShellResult] =
    useState<AndroidAdbShellResponse | null>(null)

  const [pkgScope, setPkgScope] = useState<"third-party" | "all">("third-party")
  const [pkgQuery, setPkgQuery] = useState("")
  const [apkPath, setApkPath] = useState("")
  const [apkReplace, setApkReplace] = useState(true)
  const [apkGrant, setApkGrant] = useState(false)
  const [confirmPkgAction, setConfirmPkgAction] = useState<{
    packageName: string
    action: "clear" | "uninstall"
  } | null>(null)

  const [logLines, setLogLines] = useState("200")
  const [logLevel, setLogLevel] = useState<"V" | "D" | "I" | "W" | "E">("I")
  const [logFilter, setLogFilter] = useState("")
  const [logEnabled, setLogEnabled] = useState(false)

  const [pushLocal, setPushLocal] = useState("")
  const [pushRemote, setPushRemote] = useState("/sdcard/Download/")
  const [pullRemote, setPullRemote] = useState("/sdcard/")
  const [pullLocal, setPullLocal] = useState("~/Downloads/")

  const devices = devicesQuery.data?.devices ?? []
  const onlineDevices = devices.filter((item) => item.state === "device")

  useEffect(() => {
    if (devices.length === 0) return
    const exists = selectedSerial
      ? devices.some((item) => item.serial === selectedSerial)
      : false
    if (!exists) {
      const next = onlineDevices[0]?.serial ?? devices[0]?.serial ?? null
      onSelectSerial(next)
    }
  }, [devices, onlineDevices, selectedSerial, onSelectSerial])

  const activeDevice =
    devices.find((item) => item.serial === selectedSerial) ?? null
  const activeOnline = activeDevice?.state === "device"
  const activeSerial = activeOnline ? activeDevice.serial : null

  const deviceInfoQuery = useAndroidAdbDeviceInfo(activeSerial)
  const packagesQuery = useAndroidAdbPackages(
    {
      serial: activeSerial ?? "",
      scope: pkgScope,
      query: pkgQuery.trim() || undefined,
    },
    toolTab === "apps" && Boolean(activeSerial)
  )
  const logcatQuery = useAndroidAdbLogcat(
    {
      serial: activeSerial ?? "",
      lines: Number.parseInt(logLines, 10) || 200,
      level: logLevel,
      filter: logFilter.trim() || undefined,
    },
    toolTab === "logcat" && logEnabled && Boolean(activeSerial)
  )

  const runShell = async (cmdOverride?: string) => {
    if (!activeSerial) return
    const command = (cmdOverride ?? shellCmd).trim()
    if (!command) return
    if (cmdOverride) setShellCmd(command)
    const res = await shellMutation.mutateAsync({
      serial: activeSerial,
      command,
      timeoutMs: 15_000,
    })
    setShellResult(res)
  }

  const handleDownloadScreenshot = () => {
    const shot = screenshotMutation.data
    if (!shot) return
    const a = document.createElement("a")
    a.href = shot.dataUrl
    a.download = `adb-${shot.serial.replace(/[^A-Za-z0-9._-]/g, "_")}-${shot.capturedAt}.png`
    a.click()
  }

  if (devicesQuery.error) {
    return (
      <Alert variant="destructive">
        <AlertTitle>读取 ADB 设备列表失败</AlertTitle>
        <AlertDescription>{devicesQuery.error.message}</AlertDescription>
      </Alert>
    )
  }

  if (devicesQuery.isPending) {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-28" />
        <Skeleton className="h-56" />
      </div>
    )
  }

  const data = devicesQuery.data
  if (!data) return null

  return (
    <div className="flex flex-col gap-3">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="text-base">ADB 设备与连接管理</CardTitle>
            <Badge variant={data.adbInstalled ? "default" : "destructive"}>
              {data.adbInstalled ? "ADB 就绪" : "未安装 ADB"}
            </Badge>
            <Badge variant="outline">
              在线 {onlineDevices.length} / {devices.length}
            </Badge>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={devicesQuery.isFetching}
              onClick={() => void devicesQuery.refetch()}
            >
              <RefreshCw />
              刷新设备
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!data.adbInstalled || connMutation.isPending}
              onClick={() => setConfirmRestartServer(true)}
            >
              <RotateCcw />
              重启 ADB 服务
            </Button>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="flex flex-1 flex-col gap-1.5">
              <Label htmlFor="adb-connect-addr">无线 / TCP 连接地址</Label>
              <Input
                id="adb-connect-addr"
                value={connectAddr}
                onChange={(e) => setConnectAddr(e.target.value)}
                placeholder="例如 192.168.1.50:5555 或 127.0.0.1:5555"
              />
            </div>
            <Button
              size="sm"
              disabled={
                !data.adbInstalled ||
                !connectAddr.trim() ||
                connMutation.isPending
              }
              onClick={() =>
                connMutation.mutate({
                  action: "connect",
                  address: connectAddr.trim(),
                })
              }
            >
              <Plug />
              连接
            </Button>
          </div>

          {data.adbVersion ? (
            <p className="text-xs text-muted-foreground">
              {data.adbVersion}
              {data.adbPath ? ` · ${data.adbPath}` : ""}
            </p>
          ) : null}

          {devices.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>未检测到 Android 设备</EmptyTitle>
                <EmptyDescription>
                  请插好 USB 数据线并开启「USB 调试」，或通过上方 TCP/IP
                  地址连接无线设备 / Redroid 容器。
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
              {devices.map((device) => {
                const isSelected = device.serial === selectedSerial
                return (
                  <div
                    key={device.serial}
                    className={`flex flex-col gap-2 rounded-lg border p-3 transition-colors ${
                      isSelected
                        ? "border-primary bg-primary/5"
                        : "border-border hover:bg-muted/30"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectSerial(device.serial)}
                        className="flex min-w-0 items-center gap-2 text-left"
                      >
                        <Smartphone className="size-4 shrink-0" />
                        <span className="truncate font-mono text-sm font-medium">
                          {device.serial}
                        </span>
                      </button>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant={stateBadgeVariant(device.state)}>
                          {stateLabel(device)}
                        </Badge>
                        <Badge variant="outline">
                          {transportLabel(device.transport)}
                        </Badge>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      {device.model ? <span>型号：{device.model}</span> : null}
                      {device.device ? (
                        <span>代号：{device.device}</span>
                      ) : null}
                      {device.product ? (
                        <span>产品：{device.product}</span>
                      ) : null}
                      {device.transportId ? (
                        <span>TID：{device.transportId}</span>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <Button
                        size="sm"
                        variant={isSelected ? "default" : "outline"}
                        onClick={() => onSelectSerial(device.serial)}
                      >
                        {isSelected ? "当前目标" : "选为目标"}
                      </Button>
                      {device.state === "device" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => onOpenScrcpy(device.serial)}
                        >
                          <MonitorSmartphone />
                          投屏
                        </Button>
                      ) : null}
                      {device.transport === "usb" &&
                      device.state === "device" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={connMutation.isPending}
                          onClick={() =>
                            connMutation.mutate({
                              action: "tcpip",
                              serial: device.serial,
                              port: 5555,
                            })
                          }
                        >
                          <Wifi />开 5555
                        </Button>
                      ) : null}
                      {device.transport === "tcp" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={connMutation.isPending}
                          onClick={() =>
                            connMutation.mutate({
                              action: "disconnect",
                              address: device.serial,
                            })
                          }
                        >
                          <Unplug />
                          断开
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

      {activeDevice && !activeOnline ? (
        <Alert>
          <AlertTitle>
            目标设备 {activeDevice.serial} 暂不可操作（
            {stateLabel(activeDevice)}）
          </AlertTitle>
          <AlertDescription>
            {activeDevice.state === "unauthorized"
              ? "请在安卓设备屏幕上点击「允许 USB 调试」。"
              : "请检查数据线、网络连接或等待设备完成启动后刷新列表。"}
          </AlertDescription>
        </Alert>
      ) : null}

      {activeSerial ? (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-base">
                目标操作：<span className="font-mono">{activeSerial}</span>
              </CardTitle>
              {deviceInfoQuery.data?.model ? (
                <Badge variant="outline">{deviceInfoQuery.data.model}</Badge>
              ) : null}
              {deviceInfoQuery.data?.androidVersion ? (
                <Badge variant="outline">
                  Android {deviceInfoQuery.data.androidVersion}
                  {deviceInfoQuery.data.sdkInt
                    ? ` (API ${deviceInfoQuery.data.sdkInt})`
                    : ""}
                </Badge>
              ) : null}
            </div>
            {deviceInfoQuery.data?.batteryLevel !== null &&
            deviceInfoQuery.data?.batteryLevel !== undefined ? (
              <Badge variant="secondary" className="gap-1">
                <Battery className="size-3" />
                {deviceInfoQuery.data.batteryLevel}%
              </Badge>
            ) : null}
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {deviceInfoQuery.data ? (
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-md border bg-muted/20 p-2.5 text-xs sm:grid-cols-4">
                <div>
                  <span className="text-muted-foreground">品牌：</span>
                  <span>
                    {deviceInfoQuery.data.brand ??
                      deviceInfoQuery.data.manufacturer ??
                      "—"}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">ABI：</span>
                  <span className="font-mono">
                    {deviceInfoQuery.data.abi ?? "—"}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">屏幕：</span>
                  <span>
                    {deviceInfoQuery.data.screenSize ?? "—"}
                    {deviceInfoQuery.data.density
                      ? ` (${deviceInfoQuery.data.density} dpi)`
                      : ""}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">Wi-Fi IP：</span>
                  <span className="font-mono">
                    {deviceInfoQuery.data.ipAddress ?? "—"}
                  </span>
                </div>
              </div>
            ) : null}

            <Tabs
              value={toolTab}
              onValueChange={setToolTab}
              className="flex flex-col gap-3"
            >
              <div className="w-full overflow-x-auto">
                <TabsList className="w-fit">
                  <TabsTrigger value="control" className="gap-1.5">
                    <Power className="size-3.5" />
                    控制与截屏
                  </TabsTrigger>
                  <TabsTrigger value="fingerprint" className="gap-1.5">
                    <Fingerprint className="size-3.5" />
                    指纹
                  </TabsTrigger>
                  <TabsTrigger value="apps" className="gap-1.5">
                    <Package className="size-3.5" />
                    应用管理
                  </TabsTrigger>
                  <TabsTrigger value="shell" className="gap-1.5">
                    <Terminal className="size-3.5" />
                    Shell
                  </TabsTrigger>
                  <TabsTrigger value="logcat" className="gap-1.5">
                    <ScrollText className="size-3.5" />
                    Logcat
                  </TabsTrigger>
                  <TabsTrigger value="files" className="gap-1.5">
                    <FolderSync className="size-3.5" />
                    文件传输
                  </TabsTrigger>
                </TabsList>
              </div>

              <TabsContent value="control" className="flex flex-col gap-3">
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={controlMutation.isPending}
                    onClick={() =>
                      controlMutation.mutate({
                        action: "keyevent",
                        serial: activeSerial,
                        keycode: "KEYCODE_BACK",
                      })
                    }
                  >
                    <ArrowLeft />
                    返回
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={controlMutation.isPending}
                    onClick={() =>
                      controlMutation.mutate({
                        action: "keyevent",
                        serial: activeSerial,
                        keycode: "KEYCODE_HOME",
                      })
                    }
                  >
                    <Home />
                    主页
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={controlMutation.isPending}
                    onClick={() =>
                      controlMutation.mutate({
                        action: "keyevent",
                        serial: activeSerial,
                        keycode: "KEYCODE_APP_SWITCH",
                      })
                    }
                  >
                    <Layers />
                    最近任务
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={controlMutation.isPending}
                    onClick={() =>
                      controlMutation.mutate({
                        action: "keyevent",
                        serial: activeSerial,
                        keycode: "KEYCODE_POWER",
                      })
                    }
                  >
                    <Power />
                    电源键
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={controlMutation.isPending}
                    onClick={() =>
                      controlMutation.mutate({
                        action: "keyevent",
                        serial: activeSerial,
                        keycode: "KEYCODE_VOLUME_UP",
                      })
                    }
                  >
                    <Volume2 />
                    音量+
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={controlMutation.isPending}
                    onClick={() =>
                      controlMutation.mutate({
                        action: "keyevent",
                        serial: activeSerial,
                        keycode: "KEYCODE_VOLUME_DOWN",
                      })
                    }
                  >
                    <Volume1 />
                    音量-
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={controlMutation.isPending}
                    onClick={() =>
                      controlMutation.mutate({
                        action: "keyevent",
                        serial: activeSerial,
                        keycode: "KEYCODE_VOLUME_MUTE",
                      })
                    }
                  >
                    <VolumeX />
                    静音
                  </Button>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                  <div className="flex flex-1 flex-col gap-1.5">
                    <Label htmlFor="adb-input-text">
                      发送文本到焦点输入框（ASCII）
                    </Label>
                    <Input
                      id="adb-input-text"
                      value={inputText}
                      onChange={(e) => setInputText(e.target.value)}
                      placeholder="输入英文、数字或 URL"
                    />
                  </div>
                  <Button
                    size="sm"
                    disabled={controlMutation.isPending || !inputText.trim()}
                    onClick={() => {
                      controlMutation.mutate({
                        action: "text",
                        serial: activeSerial,
                        text: inputText,
                      })
                      setInputText("")
                    }}
                  >
                    <Send />
                    发送文本
                  </Button>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    disabled={screenshotMutation.isPending}
                    onClick={() => screenshotMutation.mutate(activeSerial)}
                  >
                    <Camera />
                    截取屏幕
                  </Button>
                  {screenshotMutation.data ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={handleDownloadScreenshot}
                    >
                      <Download />
                      下载截图（{formatBytes(screenshotMutation.data.bytes)}）
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={controlMutation.isPending}
                    onClick={() => setConfirmReboot("system")}
                  >
                    <RotateCcw />
                    重启设备
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={controlMutation.isPending}
                    onClick={() => setConfirmReboot("recovery")}
                  >
                    重启至 Recovery
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={controlMutation.isPending}
                    onClick={() => setConfirmReboot("bootloader")}
                  >
                    重启至 Bootloader
                  </Button>
                </div>

                {screenshotMutation.data ? (
                  <div className="flex flex-col gap-2 rounded-lg border bg-muted/20 p-3">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>
                        截图设备：{screenshotMutation.data.serial} ·{" "}
                        {new Date(
                          screenshotMutation.data.capturedAt
                        ).toLocaleTimeString()}
                      </span>
                      <span>{formatBytes(screenshotMutation.data.bytes)}</span>
                    </div>
                    <img
                      src={screenshotMutation.data.dataUrl}
                      alt={`${screenshotMutation.data.serial} 屏幕截图`}
                      className="max-h-96 w-fit rounded border object-contain"
                    />
                  </div>
                ) : null}
              </TabsContent>

              <TabsContent value="fingerprint">
                <FingerprintTab
                  serial={activeSerial}
                  active={toolTab === "fingerprint"}
                />
              </TabsContent>

              <TabsContent value="apps" className="flex flex-col gap-3">
                <div className="grid grid-cols-1 gap-2 rounded-lg border p-3 sm:grid-cols-12 sm:items-end">
                  <div className="flex flex-col gap-1.5 sm:col-span-6">
                    <Label htmlFor="adb-apk-path">宿主机 APK 文件路径</Label>
                    <Input
                      id="adb-apk-path"
                      value={apkPath}
                      onChange={(e) => setApkPath(e.target.value)}
                      placeholder="例如 ~/Downloads/app.apk"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-4 sm:col-span-4">
                    <div className="flex items-center gap-1.5 text-xs">
                      <Checkbox
                        id="adb-apk-replace"
                        checked={apkReplace}
                        onCheckedChange={(checked) =>
                          setApkReplace(checked === true)
                        }
                      />
                      <Label htmlFor="adb-apk-replace" className="text-xs">
                        覆盖安装 (-r)
                      </Label>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs">
                      <Checkbox
                        id="adb-apk-grant"
                        checked={apkGrant}
                        onCheckedChange={(checked) =>
                          setApkGrant(checked === true)
                        }
                      />
                      <Label htmlFor="adb-apk-grant" className="text-xs">
                        自动授权 (-g)
                      </Label>
                    </div>
                  </div>
                  <div className="sm:col-span-2">
                    <Button
                      size="sm"
                      className="w-full"
                      disabled={installMutation.isPending || !apkPath.trim()}
                      onClick={() =>
                        installMutation.mutate({
                          serial: activeSerial,
                          apkPath: apkPath.trim(),
                          replace: apkReplace,
                          grantPermissions: apkGrant,
                        })
                      }
                    >
                      安装 APK
                    </Button>
                  </div>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <div className="flex-1">
                    <Input
                      aria-label="筛选应用包名"
                      value={pkgQuery}
                      onChange={(e) => setPkgQuery(e.target.value)}
                      placeholder="按包名关键词筛选..."
                    />
                  </div>
                  <div className="flex gap-2">
                    <Select
                      value={pkgScope}
                      onValueChange={(value) =>
                        setPkgScope(value === "all" ? "all" : "third-party")
                      }
                    >
                      <SelectTrigger aria-label="应用范围" className="w-32">
                        <SelectValue>
                          {pkgScope === "all" ? "全部应用" : "第三方应用"}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="third-party">第三方应用</SelectItem>
                        <SelectItem value="all">全部应用</SelectItem>
                      </SelectContent>
                    </Select>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={packagesQuery.isFetching}
                      onClick={() => void packagesQuery.refetch()}
                    >
                      <RefreshCw />
                      刷新
                    </Button>
                  </div>
                </div>

                {packagesQuery.isPending ? (
                  <Skeleton className="h-48" />
                ) : packagesQuery.error ? (
                  <Alert variant="destructive">
                    <AlertTitle>读取应用列表失败</AlertTitle>
                    <AlertDescription>
                      {packagesQuery.error.message}
                    </AlertDescription>
                  </Alert>
                ) : (packagesQuery.data?.packages.length ?? 0) === 0 ? (
                  <Empty>
                    <EmptyHeader>
                      <EmptyTitle>未匹配到应用</EmptyTitle>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  <div className="max-h-96 overflow-auto rounded-lg border">
                    <div className="divide-y">
                      {packagesQuery.data?.packages.map((pkg) => (
                        <div
                          key={pkg}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                        >
                          <span className="min-w-0 flex-1 truncate font-mono">
                            {pkg}
                          </span>
                          <div className="flex flex-wrap gap-1">
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={packageActionMutation.isPending}
                              onClick={() =>
                                packageActionMutation.mutate({
                                  serial: activeSerial,
                                  packageName: pkg,
                                  action: "launch",
                                })
                              }
                            >
                              <Play />
                              启动
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={packageActionMutation.isPending}
                              onClick={() =>
                                packageActionMutation.mutate({
                                  serial: activeSerial,
                                  packageName: pkg,
                                  action: "force-stop",
                                })
                              }
                            >
                              <Square />
                              强停
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={packageActionMutation.isPending}
                              onClick={() =>
                                setConfirmPkgAction({
                                  packageName: pkg,
                                  action: "clear",
                                })
                              }
                            >
                              <Eraser />
                              清数据
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`卸载 ${pkg}`}
                              disabled={packageActionMutation.isPending}
                              onClick={() =>
                                setConfirmPkgAction({
                                  packageName: pkg,
                                  action: "uninstall",
                                })
                              }
                            >
                              <Trash2 />
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </TabsContent>

              <TabsContent value="shell" className="flex flex-col gap-3">
                <div className="flex flex-wrap gap-1.5">
                  {SHELL_PRESETS.map((preset) => (
                    <Button
                      key={preset.cmd}
                      size="sm"
                      variant="outline"
                      disabled={shellMutation.isPending}
                      onClick={() => void runShell(preset.cmd)}
                    >
                      {preset.label}
                    </Button>
                  ))}
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="adb-shell-cmd">adb shell 命令</Label>
                  <Textarea
                    id="adb-shell-cmd"
                    rows={2}
                    value={shellCmd}
                    onChange={(e) => setShellCmd(e.target.value)}
                    placeholder="输入要在设备上执行的 shell 命令"
                    className="font-mono text-xs"
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      disabled={shellMutation.isPending || !shellCmd.trim()}
                      onClick={() => void runShell()}
                    >
                      <Terminal />
                      执行
                    </Button>
                    {shellResult ? (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            void copyText(
                              `${shellResult.stdout}${shellResult.stderr}`,
                              "命令输出"
                            )
                          }
                        >
                          <Copy />
                          复制输出
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setShellResult(null)}
                        >
                          清空
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>
                {shellResult ? (
                  <div className="flex flex-col gap-1.5 rounded-lg border bg-muted/30 p-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <Badge
                        variant={
                          shellResult.exitCode === 0 ? "default" : "destructive"
                        }
                      >
                        退出码：{shellResult.exitCode ?? "未知"}
                      </Badge>
                      <span>{shellResult.durationMs} ms</span>
                      {shellResult.truncated ? (
                        <span>（输出已截断）</span>
                      ) : null}
                    </div>
                    <pre className="max-h-96 overflow-auto font-mono text-xs whitespace-pre-wrap">
                      {shellResult.stdout || shellResult.stderr
                        ? `${shellResult.stdout}${shellResult.stderr ? `\n${shellResult.stderr}` : ""}`.trim()
                        : "（无输出）"}
                    </pre>
                  </div>
                ) : null}
              </TabsContent>

              <TabsContent value="logcat" className="flex flex-col gap-3">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-end">
                  <div className="flex flex-col gap-1.5 sm:col-span-2">
                    <Label htmlFor="adb-log-lines">行数</Label>
                    <Input
                      id="adb-log-lines"
                      type="number"
                      min={20}
                      max={1000}
                      value={logLines}
                      onChange={(e) => setLogLines(e.target.value)}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5 sm:col-span-2">
                    <Label>最低级别</Label>
                    <Select
                      value={logLevel}
                      onValueChange={(value) => {
                        if (
                          value === "V" ||
                          value === "D" ||
                          value === "I" ||
                          value === "W" ||
                          value === "E"
                        ) {
                          setLogLevel(value)
                        }
                      }}
                    >
                      <SelectTrigger aria-label="日志级别">
                        <SelectValue>{logLevel}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="V">V (Verbose)</SelectItem>
                        <SelectItem value="D">D (Debug)</SelectItem>
                        <SelectItem value="I">I (Info)</SelectItem>
                        <SelectItem value="W">W (Warn)</SelectItem>
                        <SelectItem value="E">E (Error)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex flex-col gap-1.5 sm:col-span-5">
                    <Label htmlFor="adb-log-filter">关键词过滤</Label>
                    <Input
                      id="adb-log-filter"
                      value={logFilter}
                      onChange={(e) => setLogFilter(e.target.value)}
                      placeholder="按 Tag 或文本筛选（可选）"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <Button
                      size="sm"
                      className="w-full"
                      disabled={logcatQuery.isFetching}
                      onClick={() => {
                        if (!logEnabled) {
                          setLogEnabled(true)
                        } else {
                          void logcatQuery.refetch()
                        }
                      }}
                    >
                      <RefreshCw />
                      读取 Logcat
                    </Button>
                  </div>
                </div>

                {logcatQuery.error ? (
                  <Alert variant="destructive">
                    <AlertTitle>读取 Logcat 失败</AlertTitle>
                    <AlertDescription>
                      {logcatQuery.error.message}
                    </AlertDescription>
                  </Alert>
                ) : logcatQuery.data ? (
                  <pre className="max-h-96 overflow-auto rounded-lg border bg-muted/30 p-3 font-mono text-xs whitespace-pre-wrap">
                    {logcatQuery.data.text}
                  </pre>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    点击「读取 Logcat」拉取当前设备的最近日志。
                  </p>
                )}
              </TabsContent>

              <TabsContent
                value="files"
                className="grid grid-cols-1 gap-3 lg:grid-cols-2"
              >
                <div className="flex flex-col gap-2.5 rounded-lg border p-3">
                  <div className="text-sm font-medium">
                    推送文件到设备（adb push）
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="adb-push-local">宿主机本地路径</Label>
                    <Input
                      id="adb-push-local"
                      value={pushLocal}
                      onChange={(e) => setPushLocal(e.target.value)}
                      placeholder="例如 ~/Downloads/test.txt"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="adb-push-remote">设备目标路径</Label>
                    <Input
                      id="adb-push-remote"
                      value={pushRemote}
                      onChange={(e) => setPushRemote(e.target.value)}
                      placeholder="/sdcard/Download/"
                    />
                  </div>
                  <Button
                    size="sm"
                    disabled={
                      transferMutation.isPending ||
                      !pushLocal.trim() ||
                      !pushRemote.trim()
                    }
                    onClick={() =>
                      transferMutation.mutate({
                        direction: "push",
                        serial: activeSerial,
                        localPath: pushLocal.trim(),
                        remotePath: pushRemote.trim(),
                      })
                    }
                  >
                    推送到设备
                  </Button>
                </div>

                <div className="flex flex-col gap-2.5 rounded-lg border p-3">
                  <div className="text-sm font-medium">
                    从设备拉取文件（adb pull）
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="adb-pull-remote">设备文件路径</Label>
                    <Input
                      id="adb-pull-remote"
                      value={pullRemote}
                      onChange={(e) => setPullRemote(e.target.value)}
                      placeholder="/sdcard/DCIM/..."
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="adb-pull-local">宿主机保存路径</Label>
                    <Input
                      id="adb-pull-local"
                      value={pullLocal}
                      onChange={(e) => setPullLocal(e.target.value)}
                      placeholder="~/Downloads/"
                    />
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={
                      transferMutation.isPending ||
                      !pullRemote.trim() ||
                      !pullLocal.trim()
                    }
                    onClick={() =>
                      transferMutation.mutate({
                        direction: "pull",
                        serial: activeSerial,
                        remotePath: pullRemote.trim(),
                        localPath: pullLocal.trim(),
                      })
                    }
                  >
                    拉取到宿主机
                  </Button>
                </div>
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
      ) : null}

      <AlertDialog
        open={confirmRestartServer}
        onOpenChange={setConfirmRestartServer}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>重启本机 ADB 服务？</AlertDialogTitle>
            <AlertDialogDescription>
              将执行 adb kill-server 和 start-server，当前正在进行中的投屏与 TCP
              连接可能会短暂中断。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                connMutation.mutate({ action: "restart-server" })
                setConfirmRestartServer(false)
              }}
            >
              重启 ADB 服务
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={confirmReboot !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmReboot(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              重启设备 {activeSerial}
              {confirmReboot === "recovery"
                ? " 至 Recovery"
                : confirmReboot === "bootloader"
                  ? " 至 Bootloader"
                  : ""}
              ？
            </AlertDialogTitle>
            <AlertDialogDescription>
              设备将立即重启，正在运行的应用与投屏会话会中断。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (activeSerial && confirmReboot) {
                  controlMutation.mutate({
                    action: "reboot",
                    serial: activeSerial,
                    mode: confirmReboot,
                  })
                }
                setConfirmReboot(null)
              }}
            >
              立即重启
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={confirmPkgAction !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmPkgAction(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmPkgAction?.action === "uninstall"
                ? `卸载应用 ${confirmPkgAction.packageName}？`
                : `清除应用数据 ${confirmPkgAction?.packageName}？`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmPkgAction?.action === "uninstall"
                ? "将从设备上移除该应用及其数据，操作无法撤销。"
                : "将清空该应用的全部缓存与登录/本地数据。"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (activeSerial && confirmPkgAction) {
                  packageActionMutation.mutate({
                    serial: activeSerial,
                    packageName: confirmPkgAction.packageName,
                    action: confirmPkgAction.action,
                  })
                }
                setConfirmPkgAction(null)
              }}
            >
              {confirmPkgAction?.action === "uninstall"
                ? "卸载应用"
                : "清除数据"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
